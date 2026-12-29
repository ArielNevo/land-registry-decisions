"""GraphRAG layer, built without an LLM.

Inputs : data/corpus.jsonl, rag/passages.json, rag/embeddings.i8.npy
Outputs (rag/):
  doc_embeddings.npy   one vector per decision (mean of its chunks, normalised), row order = doc_ids.json
  doc_ids.json
  similar.json         {doc_id: [[other_id, cosine], ...]}  top-10 semantic neighbours
  communities.json     topic communities (Louvain over the semantic kNN graph) with extractive "reports"
  community_embeddings.npy
  doc_tags.json        {doc_id: {issues, laws, keywords, community}}
  graph.json / graph.graphml   knowledge graph: rulings, issues, laws, sections, offices, supervisors,
                               outcomes, communities, with typed edges
  cites.json           {doc_id: {section_id: times}} — sections of the statutes each ruling cites, read from its text
  layout.json          2-D positions for the site's graph view
"""
import json
import os
import re
import sys
from collections import Counter, defaultdict

import networkx as nx
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hebrew import DOMAIN_STOP, STOP, Stemmer, tokens  # noqa: E402
from lexicon import citations, section_index, tag  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAG = os.path.join(ROOT, "rag")
K = 10

EXTRA_STOP = set("""
הצדדים הצד לדברי לדבריו לדבריה פסק מתן הגשת הגיש הגישה אינו אינה הבקשה בקשה מועד יום ימים טעות כאשר
לאחר מכן במהלך עת בעת נקבע נקבעה ניתנה ניתן נתן נתנה הוא היא עליו כי זה שלא רבה רב כך לפיכך מן ועל
""".split())

# ADAPT: write rag/topic_names.json after reading each community's central titles.
TOPIC_NAMES_PATH = os.path.join(RAG, "topic_names.json")
TOPIC_NAMES = json.load(open(TOPIC_NAMES_PATH, encoding="utf-8")) if os.path.exists(TOPIC_NAMES_PATH) else []


def load():
    rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
    psg = json.load(open(os.path.join(RAG, "passages.json")))
    emb = np.load(os.path.join(RAG, "embeddings.i8.npy")).astype(np.float32) * np.load(os.path.join(RAG, "embeddings.scale.npy"))
    assert len(psg) == len(emb) and psg[-1][0] == len(rows) - 1, "passages and corpus are out of step: run 03 again"
    for r in rows:
        r["body"] = r["text"][r.get("body_start", 0):]
    return rows, psg, emb


def doc_vectors(rows, psg, emb):
    """a ruling's subject is stated in its title, its summary and its opening; the rest counts for less"""
    acc = np.zeros((len(rows), emb.shape[1]), dtype=np.float32)
    nth = Counter()
    n_of = Counter(p[0] for p in psg)
    for (d, s, _), v in zip(psg, emb):
        k = nth[d]
        nth[d] += 1
        rest = max(1, n_of[d] - 4)
        acc[d] += v * (3.0 if s < 0 else 1.0 if k <= 3 else 2.0 / rest)
    acc /= np.linalg.norm(acc, axis=1, keepdims=True)
    return [r["id"] for r in rows], acc


PHRASES = None   # bigrams seen in at least 3 decisions (set in main)


def ctfidf(groups, stemmer, surface, topn=8):
    """class-based TF-IDF: terms that characterise each group of documents (uni + bigrams)."""
    drop = STOP | DOMAIN_STOP | EXTRA_STOP
    tf = {}
    df = Counter()
    for g, texts in groups.items():
        c = Counter()
        for tx in texts:
            # bigrams only from words adjacent inside one sentence/clause
            for seg in re.split(r"[.,;:!?\n()\[\]\"״–-]+", tx):
                seq = []
                for raw in tokens(seg):
                    st = stemmer(raw)
                    ok = raw not in drop and st not in drop and len(st) > 2 and not st.isdigit()
                    seq.append(st if ok else None)
                c.update(t for t in seq if t)
                c.update(a + " " + b for a, b in zip(seq, seq[1:]) if a and b)
        tf[g] = c
        df.update(set(c))
    n = len(groups)
    out = {}
    for g, c in tf.items():
        total = sum(c.values()) or 1
        scored = []
        for t, f in c.items():
            if f < 3 and n < 100:
                continue
            if " " in t and PHRASES is not None and t not in PHRASES:
                continue
            if n >= 100 and f < 2:
                continue
            w = (f / total) * np.log(1 + n / df[t])
            if " " in t:
                w *= 1.8
            scored.append((w, t))
        scored.sort(reverse=True)
        picked = []
        for _, t in scored:
            if any(t in p or p in t for p in picked):
                continue
            picked.append(t)
            if len(picked) == topn:
                break
        out[g] = [" ".join(surface.get(x, x) for x in t.split(" ")) for t in picked]
    return out


def curate(comms, knn):
    """Apply the human reading of the groups (rag/topic_names.json): groups that are one topic are joined, and a group that
    was formed by a shared opening formula and not by a subject is dissolved, each ruling going to the topic of its neighbours."""
    comms = [set(c) for c in comms]
    hit = lambda c, t: any(len(set(g) & c) >= 3 for g in t["signatures"])
    loose = set()
    for t in TOPIC_NAMES:
        same = [c for c in comms if hit(c, t)]
        if not same:
            continue
        comms = [c for c in comms if c not in same]
        if t.get("dissolve"):
            loose |= set().union(*same)
        else:
            comms.append(set().union(*same))
    return place(comms, loose, knn)


def place(comms, loose, knn):
    """each loose decision goes to the topic of its neighbours"""
    of = {d: i for i, c in enumerate(comms) for d in c}
    while loose:
        votes = {}
        for d in loose:
            w = Counter()
            for o in knn[d]:
                if o in of:
                    w[of[o]] += knn[d][o]["w2"]
            if w:
                votes[d] = w.most_common(1)[0][0]
        if not votes:
            break
        for d, i in votes.items():
            comms[i].add(d); of[d] = i; loose.discard(d)
    return comms + ([loose] if loose else [])


def main():
    all_rows, psg, emb = load()
    all_by_id = {r["id"]: r for r in all_rows}
    all_ids, all_dv = doc_vectors(all_rows, psg, emb)
    np.save(os.path.join(RAG, "doc_embeddings.npy"), all_dv.astype(np.float16))
    json.dump(all_ids, open(os.path.join(RAG, "doc_ids.json"), "w"))
    # The map, the topics and the keyword statistics are built from rulings and appeals. Procedures, sections of
    # statutes and activity reports are searchable and get neighbours, but they are not points on the map.
    is_core = lambda r: r["source"] in ("verdicts", "appeals") and len(r["text"]) > 200
    core = np.array([is_core(r) for r in all_rows])
    rows = [r for r in all_rows if is_core(r)]
    extra = [r for r in all_rows if not is_core(r)]
    by_id = {r["id"]: r for r in rows}
    ids, dv = [d for d, c in zip(all_ids, core) if c], all_dv[core]

    sim = dv @ dv.T
    np.fill_diagonal(sim, -1)
    similar = {}
    xsim = all_dv[~core] @ all_dv.T
    xids = [d for d, c in zip(all_ids, core) if not c]
    pos_of = {d: i for i, d in enumerate(all_ids)}
    for i, d in enumerate(xids):
        xsim[i, pos_of[d]] = -1
        top = np.argsort(-xsim[i])[:K]
        similar[d] = [[all_ids[j], round(float(xsim[i, j]), 4)] for j in top]
    knn = nx.Graph()
    knn.add_nodes_from(ids)
    for i, d in enumerate(ids):
        top = np.argsort(-sim[i])[:K]
        similar[d] = [[ids[j], round(float(sim[i, j]), 4)] for j in top]
        for j in top[:8]:
            w = float(sim[i, j])
            if knn.has_edge(d, ids[j]):
                knn[d][ids[j]]["weight"] = max(knn[d][ids[j]]["weight"], w)
            else:
                knn.add_edge(d, ids[j], weight=w)
    json.dump(similar, open(os.path.join(RAG, "similar.json"), "w", encoding="utf-8"), ensure_ascii=False)

    # Sharpen weights so Louvain separates topics rather than one giant blob.
    for a, b, e in knn.edges(data=True):
        e["w2"] = max(e["weight"] - 0.75, 0.001) ** 2
    # The grouping is unstable: a few corrected digits are enough to merge or split topics. --keep-topics keeps the groups of
    # rag/communities.json, and only decisions that are new there are placed, with the topic of their neighbours.
    if "--keep-topics" in sys.argv:
        kept = [set(r["members"]) & set(ids) for r in json.load(open(os.path.join(RAG, "communities.json"), encoding="utf-8"))]
        comms = place([c for c in kept if c], set(ids) - set().union(*kept), knn)
    else:
        comms = curate(nx.community.louvain_communities(knn, weight="w2", resolution=1.25, seed=42), knn)
    comms = sorted(comms, key=len, reverse=True)
    comm_of = {d: ci for ci, c in enumerate(comms) for d in c}

    stemmer = Stemmer([r["title"] + " " + (r.get("text") or "") for r in rows])
    surface = {}
    sc = Counter()
    for r in rows:
        for t in tokens(r["title"] + " " + (r.get("body") or "")):
            sc[(stemmer(t), t)] += 1
    for (s, t), n in sc.most_common():
        surface.setdefault(s, t)

    groups = {ci: [((by_id[d].get("official_summary") or by_id[d].get("summary") or "") + " ") * 2 + by_id[d]["body"][:1500] for d in c] for ci, c in enumerate(comms)}
    global PHRASES
    df_bi = Counter()
    for r in rows:
        bis = set()
        for seg in re.split(r"[.,;:!?\n()\[\]\"״–-]+", (r.get("summary") or "") + "\n" + r["body"][:4000]):
            seq = [stemmer(t) for t in tokens(seg) if t not in STOP]
            bis.update(a + " " + b for a, b in zip(seq, seq[1:]))
        df_bi.update(bis)
    PHRASES = {b for b, n in df_bi.items() if n >= 3}
    labels = ctfidf(groups, stemmer, surface)
    doc_kw = ctfidf({r["id"]: [(r.get("summary") or "") + " " + r["body"][:12000]] for r in rows},
                    stemmer, surface, topn=6)

    tags = {}
    for r in rows:
        issues, laws = tag(r)
        tags[r["id"]] = {"issues": issues, "laws": laws, "keywords": doc_kw.get(r["id"], []), "community": comm_of[r["id"]]}
    for r in extra:                         # procedures and sections: issues from their own (short) text
        issues, laws = tag(r) if r["source"] in ("procedures", "appeals", "verdicts") else ([], [])
        tags[r["id"]] = {"issues": issues, "laws": laws, "keywords": [], "community": None}

    laws_rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "laws.jsonl"), encoding="utf-8")]
    ix = section_index(laws_rows)
    cites = {r["id"]: citations(r["text"], ix) for r in all_rows if r["source"] in ("verdicts", "appeals", "procedures")}
    cites = {d: c for d, c in cites.items() if c}
    json.dump(cites, open(os.path.join(RAG, "cites.json"), "w"))

    idx = {d: i for i, d in enumerate(ids)}
    reports, cents = [], []
    for ci, c in enumerate(comms):
        members = list(c)
        cv = dv[[idx[d] for d in members]].mean(0)
        cv /= np.linalg.norm(cv)
        cents.append(cv)
        central = sorted(members, key=lambda d: -float(dv[idx[d]] @ cv))
        years = sorted(by_id[d]["year"] for d in members if by_id[d]["year"])
        issue_c = Counter(i for d in members for i in tags[d]["issues"])
        n_all = len(rows)
        glob = Counter(i for t in tags.values() for i in t["issues"])
        enriched = sorted(((issue_c[i] / len(members)) / (glob[i] / n_all) * (issue_c[i] ** 0.5), i)
                          for i in issue_c if issue_c[i] >= 4)
        main_issue = enriched[-1][1] if enriched else ""
        kws = [k for k in labels[ci] if k not in main_issue][:2]
        named = next((t for t in TOPIC_NAMES if t.get("name") and any(len(set(g) & set(members)) >= 3 for g in t["signatures"])), None)
        rep = {
            "id": ci,
            "label": named["name"] if named else (main_issue + " – " if main_issue else "") + " · ".join(kws),
            "blurb": named["blurb"] if named else "",
            "auto_label": (main_issue + " – " if main_issue else "") + " · ".join(kws),
            "main_issue": main_issue,
            "keywords": labels[ci],
            "size": len(members),
            "years": [years[0], years[-1]] if years else None,
            "offices": Counter(by_id[d]["office"] for d in members if by_id[d]["office"]).most_common(),
            "outcomes": Counter(by_id[d]["outcome"] or "לא זוהה" for d in members).most_common(),
            "top_issues": issue_c.most_common(6),
            "representative": central[:6],
            "members": central,
            # extractive report: the summaries of the most central decisions
            "report": [{"id": d, "title": by_id[d]["title"], "summary": (by_id[d].get("summary") or "")[:400]} for d in central[:3]],
        }
        reports.append(rep)
    json.dump(reports, open(os.path.join(RAG, "communities.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    np.save(os.path.join(RAG, "community_embeddings.npy"), np.asarray(cents, dtype=np.float32))
    json.dump(tags, open(os.path.join(RAG, "doc_tags.json"), "w", encoding="utf-8"), ensure_ascii=False)

    # Knowledge graph
    G = nx.Graph()
    for r in rows:
        d = r["id"]
        G.add_node(f"doc:{d}", type="ruling" if r["source"] == "verdicts" else "appeal", label=r["title"], date=r["date"] or "", year=r["year"] or 0)
        links = [("community", f"community:{comm_of[d]}", reports[comm_of[d]]["label"], "in_topic")]
        if r.get("office"):
            links.append(("office", f"office:{r['office']}", r["office"], "office"))
        if r.get("decider"):
            links.append(("decider", f"decider:{r['decider']}", r["decider"], "decided_by"))
        if r.get("outcome"):
            links.append(("outcome", f"outcome:{r['outcome']}", r["outcome"], "outcome"))
        links += [("issue", f"issue:{i}", i, "raises_issue") for i in tags[d]["issues"]]
        links += [("law", f"law:{l}", l, "cites") for l in tags[d]["laws"]]
        for typ, nid, label, rel in links:
            if nid not in G:
                G.add_node(nid, type=typ, label=label)
            G.add_edge(f"doc:{d}", nid, rel=rel)
    for a, b, e in knn.edges(data=True):
        G.add_edge(f"doc:{a}", f"doc:{b}", rel="similar_to", weight=round(e["weight"], 4))
    kinds = {"procedures": "procedure", "laws": "section", "reports": "report"}
    for r in extra:
        d = r["id"]
        G.add_node(f"doc:{d}", type=kinds.get(r["source"], "ruling"), label=r["title"], date=r.get("date") or "", year=r.get("year") or 0)
        for o, w in similar[d][:3]:
            G.add_edge(f"doc:{d}", f"doc:{o}", rel="similar_to", weight=w)
    for d, c in cites.items():
        for sec, n in c.items():
            G.add_edge(f"doc:{d}", f"doc:{sec}", rel="cites_section", weight=n)
    json.dump(nx.node_link_data(G, edges="edges"), open(os.path.join(RAG, "graph.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    ctrl = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
    for _, data in G.nodes(data=True):
        for k, v in list(data.items()):
            if isinstance(v, str):
                data[k] = ctrl.sub("", v)
    nx.write_graphml(G, os.path.join(RAG, "graph.graphml"))

    pos = nx.spring_layout(knn, weight="w2", seed=7, iterations=220, k=0.045)
    xs = np.array([p[0] for p in pos.values()]); ys = np.array([p[1] for p in pos.values()])
    layout = {d: [round(float((p[0] - xs.min()) / (np.ptp(xs) or 1)), 4), round(float((p[1] - ys.min()) / (np.ptp(ys) or 1)), 4)]
              for d, p in pos.items()}
    json.dump(layout, open(os.path.join(RAG, "layout.json"), "w"))

    print("communities", len(comms), [len(c) for c in comms])
    for rep in reports:
        print(rep["id"], rep["size"], rep["label"], "|", rep["top_issues"][:3])
        for d in rep["members"][:10]:
            print("     ", d, (by_id[d].get("official_summary") or by_id[d]["summary"])[:130].replace("\n", " "))
    print("graph", G.number_of_nodes(), "nodes", G.number_of_edges(), "edges")
    print("issues", Counter(i for t in tags.values() for i in t["issues"]).most_common())
    print("laws", Counter(i for t in tags.values() for i in t["laws"]).most_common())


if __name__ == "__main__":
    main()
