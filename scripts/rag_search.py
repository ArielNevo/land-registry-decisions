"""Local search engine over the decisions: BM25 + dense (e5) hybrid, plus GraphRAG local/global modes.

Used by scripts/search.py (CLI) and scripts/mcp_server.py (MCP tools for Claude).
Everything runs on this machine; the dense part loads the e5 model under the heavy-work lock and falls
back to BM25 alone when the lock is busy or dense=False.
"""
import json
import math
import os
import re
import sys
from collections import Counter, defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import passages as PS  # noqa: E402
from hebrew import Stemmer  # noqa: E402

ROOT = os.path.dirname(HERE)
RAG = os.path.join(ROOT, "rag")
SITE_URL = "https://arielnevo.github.io/land-registry-decisions/"


class Engine:
    def __init__(self):
        self.rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
        self.by_id = {r["id"]: r for r in self.rows}
        cuts = json.load(open(os.path.join(RAG, "passages.json")))
        self.chunks = [{"doc_id": self.rows[c[0]]["id"], "ord": 0 if c[1] < 0 else 1, "text": PS.text_of(self.rows, c)} for c in cuts]
        self.emb = np.load(os.path.join(RAG, "embeddings.i8.npy"))
        self.scale = np.load(os.path.join(RAG, "embeddings.scale.npy")).reshape(-1)
        self.cfg = json.load(open(os.path.join(RAG, "model.json")))
        self.tags = json.load(open(os.path.join(RAG, "doc_tags.json"), encoding="utf-8"))
        self.similar = json.load(open(os.path.join(RAG, "similar.json"), encoding="utf-8"))
        self.comms = json.load(open(os.path.join(RAG, "communities.json"), encoding="utf-8"))
        self.comm_emb = np.load(os.path.join(RAG, "community_embeddings.npy"))
        self.stem = Stemmer([r["title"] + " " + (r.get("text") or "") for r in self.rows])
        self._bm25_build()
        self._model = None
        self.dense_note = ""

    # ---------- BM25 over chunks ----------
    def _bm25_build(self):
        titles = {r["id"]: r["title"] for r in self.rows}
        self.tf, self.dl = [], []
        df = Counter()
        for c in self.chunks:
            ts = self.stem.terms(titles[c["doc_id"]] + " " + c["text"]) if c["ord"] else self.stem.terms(c["text"])
            cnt = Counter(ts)
            self.tf.append(cnt)
            self.dl.append(len(ts))
            df.update(cnt.keys())
        n = len(self.chunks)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}
        self.avgdl = sum(self.dl) / max(n, 1)
        self.postings = defaultdict(list)
        for i, cnt in enumerate(self.tf):
            for t in cnt:
                self.postings[t].append(i)

    def bm25(self, query, k1=1.4, b=0.75):
        qt = self.stem.terms(query)
        scores = defaultdict(float)
        for t in set(qt):
            idf = self.idf.get(t)
            if idf is None:
                continue
            for i in self.postings[t]:
                f = self.tf[i][t]
                scores[i] += idf * f * (k1 + 1) / (f + k1 * (1 - b + b * self.dl[i] / self.avgdl))
        return sorted(scores.items(), key=lambda x: -x[1])

    # ---------- dense ----------
    def _load_model(self):
        if self._model is not None:
            return self._model
        if not os.environ.get("HEAVY_LOCK_HELD"):
            sys.path.insert(0, os.path.expanduser("~/AI-Studio/scripts"))
            try:
                import heavy_guard
                heavy_guard.acquire("land registry RAG query", wait_seconds=90)
            except SystemExit:
                self.dense_note = "heavy-work lock busy: BM25 only"
                return None
            except ImportError:
                pass
        from fastembed import TextEmbedding
        self._model = TextEmbedding(self.cfg["model"], cache_dir=os.path.join(ROOT, ".cache", "fastembed"), threads=4)
        return self._model

    def embed_query(self, query):
        m = self._load_model()
        if m is None:
            return None
        v = np.asarray(next(iter(m.embed([self.cfg["query_prefix"] + query]))), dtype=np.float32)
        return v / np.linalg.norm(v)

    # ---------- filters ----------
    def _ok(self, rec, f):
        if not f:
            return True
        if f.get("office") and (rec.get("office") or "") != f["office"]:
            return False
        if f.get("outcome") and (rec.get("outcome") or "") != f["outcome"]:
            return False
        if f.get("decider") and f["decider"] not in (rec.get("decider") or ""):
            return False
        if f.get("issue") and not any(f["issue"] in i for i in self.tags[rec["id"]]["issues"]):
            return False
        y = rec.get("year") or 0
        if f.get("year_from") and y < int(f["year_from"]):
            return False
        if f.get("year_to") and y > int(f["year_to"]):
            return False
        return True

    # ---------- hybrid ----------
    def search(self, query, k=10, dense=True, filters=None, rrf_k=60):
        lex = self.bm25(query)[:300]
        ranks = defaultdict(float)
        best_chunk = {}
        for r, (ci, _) in enumerate(lex):
            ranks[ci] += 1 / (rrf_k + r)
        qv = self.embed_query(query) if dense else None
        if qv is not None:
            sims = np.concatenate([self.emb[i:i + 8192].astype(np.float32) @ qv for i in range(0, len(self.emb), 8192)]) * self.scale
            for r, ci in enumerate(np.argsort(-sims)[:300]):
                ranks[int(ci)] += 1 / (rrf_k + r)
        doc_score = defaultdict(float)
        for ci, s in sorted(ranks.items(), key=lambda x: -x[1]):
            d = self.chunks[ci]["doc_id"]
            if not self._ok(self.by_id[d], filters):
                continue
            if d not in best_chunk:
                best_chunk[d] = ci
                doc_score[d] = s
            else:
                doc_score[d] += 0.3 * s  # several matching passages raise the decision a little
        out = []
        for d, s in sorted(doc_score.items(), key=lambda x: -x[1])[:k]:
            out.append(self._card(d, score=s, chunk=self.chunks[best_chunk[d]]["text"]))
        return {"mode": "hybrid" if qv is not None else "bm25", "note": self.dense_note, "results": out}

    def _card(self, d, score=None, chunk=None):
        r = self.by_id[d]
        t = self.tags[d]
        return {
            "id": d, "title": r["title"], "date": r["date"], "source": r["source"], "office": r.get("office"), "outcome": r.get("outcome"),
            "decider": r.get("decider"), "issues": t["issues"], "laws": t["laws"],
            "topic": self._topic(t["community"]), "score": round(score, 4) if score else None,
            "passage": chunk, "summary": r.get("summary"),
            "source_url": r["url"],
            "site_url": f"{SITE_URL}#doc={d}",
        }

    def _topic(self, c):
        return self.comms[c]["label"] if c is not None else None

    # ---------- GraphRAG: local ----------
    def local(self, query, k=8, dense=True, filters=None):
        base = self.search(query, k=k, dense=dense, filters=filters)
        seeds = [r["id"] for r in base["results"]]
        expand = defaultdict(float)
        for rank, d in enumerate(seeds[:5]):
            for other, s in self.similar[d]:
                if other not in seeds and self._ok(self.by_id[other], filters):
                    expand[other] += s / (1 + rank)
        neighbours = [self._card(d, score=s) for d, s in sorted(expand.items(), key=lambda x: -x[1])[:5]]
        issue_c = Counter(i for d in seeds for i in self.tags[d]["issues"])
        law_c = Counter(l for d in seeds for l in self.tags[d]["laws"])
        topic_c = Counter(self.tags[d]["community"] for d in seeds if self.tags[d]["community"] is not None)
        base.update({
            "mode": "graph-local/" + base["mode"],
            "graph_neighbours": neighbours,
            "issues": issue_c.most_common(),
            "laws": law_c.most_common(),
            "topics": [{"id": c, "label": self.comms[c]["label"], "hits": n, "size": self.comms[c]["size"]} for c, n in topic_c.most_common()],
        })
        return base

    # ---------- GraphRAG: global ----------
    def global_(self, query, k=5, dense=True):
        qv = self.embed_query(query) if dense else None
        qt = set(self.stem.terms(query))
        scored = []
        for c, rep in enumerate(self.comms):
            kw = set(self.stem.terms(" ".join(rep["keywords"]) + " " + " ".join(i for i, _ in rep["top_issues"])))
            lex = len(qt & kw) / (len(qt) or 1)
            dense_s = float(self.comm_emb[c] @ qv) if qv is not None else 0
            scored.append((dense_s + 0.5 * lex, c))
        scored.sort(reverse=True)
        out = []
        for s, c in scored[:k]:
            rep = dict(self.comms[c])
            rep.pop("members", None)
            rep["score"] = round(s, 4)
            rep["representative"] = [self._card(d) for d in rep["representative"][:4]]
            out.append(rep)
        return {"mode": "graph-global" + ("" if qv is not None else "/lexical"), "note": self.dense_note, "communities": out}

    def get(self, d):
        r = dict(self.by_id[d])
        r.update(self.tags[d])
        r["topic"] = self._topic(self.tags[d]["community"])
        r["similar"] = [[o, s, self.by_id[o]["title"]] for o, s in self.similar[d]]
        r.pop("body", None)
        return r

    def context(self, query, k=6, dense=True, filters=None):
        """A citation-ready context block for an LLM (RAG)."""
        res = self.search(query, k=k, dense=dense, filters=filters)
        parts = []
        for i, r in enumerate(res["results"], 1):
            parts.append(f"[{i}] {r['title']} ({r['date']}, {r.get('office') or r['source']}, תוצאה: {r.get('outcome') or 'לא רלוונטי'})\n"
                         f"מקור: {r['source_url'] or r['site_url']}\n{r['passage']}")
        return "\n\n".join(parts)
