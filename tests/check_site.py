"""Consistency checks of the built site. Run after scripts/build_all.sh:  python3 tests/check_site.py
Standard library only. Exit code 1 if a check fails."""
import array
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS, DATA = os.path.join(ROOT, "docs"), os.path.join(ROOT, "docs", "data")
load = lambda f: json.load(open(os.path.join(DATA, f), encoding="utf-8"))
size = lambda f: os.path.getsize(os.path.join(DATA, f))
fails = 0


def check(ok, msg):
    global fails
    fails += not ok
    print("ok  " if ok else "FAIL", msg)


D, M, T, S, Q, G, O = (load(f) for f in ("decisions.json", "more.json", "topics.json", "stats.json", "quality.json", "graph.json", "official.json"))
corpus = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
ids = [d["id"] for d in D]
at = set(ids)
check(len(ids) == len(at), f"{len(ids)} documents, every id once")
check(ids == [r["id"] for r in corpus], "the site and data/corpus.jsonl hold the same documents in the same order")
n = {s: sum(d["src"] == s for d in D) for s in ("verdicts", "appeals", "procedures", "laws", "reports")}
merged = {s: sum(b.startswith(s[0]) for _, b in Q["duplicates"]) for s in ("verdicts", "appeals")}
check(Q["listed"]["verdicts"] == n["verdicts"] + merged["verdicts"], f"gov.il lists {Q['listed']['verdicts']} rulings = {n['verdicts']} here + {merged['verdicts']} listed twice")
check(Q["listed"]["appeals"] == n["appeals"] + merged["appeals"] + 1, f"gov.il lists {Q['listed']['appeals']} appeals = {n['appeals']} here + {merged['appeals']} listed twice + 1 empty row")
text = {i: open(os.path.join(DATA, "t", i + ".txt"), encoding="utf-8").read() for i in ids}
check(len(os.listdir(os.path.join(DATA, "t"))) == len(ids), "one text file for each document, and no others")
check(all(o in at for m in M.values() for o, _ in m.get("similar", [])), "links between similar documents lead somewhere")
check(all(0 <= s < len(D) and D[s]["src"] == "laws" for d in D for s in d.get("sec", [])), "citations lead to sections of statutes")
check(all(d.get("topic") is None or 0 <= d["topic"] < len(T) for d in D), "topic numbers are valid")
check(all(t["blurb"] and " · " not in t["label"] for t in T), f"{len(T)} topics, all with a written name")
check(sum(t["size"] for t in T) == sum(d.get("topic") is not None for d in D), "topic sizes add up")
check(all(f"{i}" for i in S["insights"]) and len(S["insights"]) >= 12, f"{len(S['insights'])} did-you-know cards")
check(not [d["id"] for d in D if d["src"] in ("verdicts", "appeals") and not str(d.get("url", "")).startswith("https://")], "every ruling links to its source")
P = array.array("I", open(os.path.join(DATA, "passages.bin"), "rb").read())
rows = len(P) // 3
check(size("passages.i4") == rows * 192 and size("passages.scale.f32") == rows * 4 and size("passages.mean.f32") == 384 * 4, f"{rows} passages and their vectors line up")
u16 = {i: len(t.encode("utf-16-le")) // 2 for i, t in text.items()}
check(all(P[k] < len(ids) and P[k + 1] + P[k + 2] <= u16[ids[P[k]]] for k in range(0, len(P), 3)), "passages lie inside their texts")
check(len({P[k] for k in range(0, len(P), 3)}) == len(ids), "every document has a passage")
html = open(os.path.join(DOCS, "index.html"), encoding="utf-8").read()
refs = set(re.findall(r'(?:src|href|poster)="(?!https?:|mailto:|tel:|#|data:)([^"?#]+)', html))
gone = sorted(r for r in refs if not os.path.exists(os.path.join(DOCS, r)))
check(not gone, f"local links of the page exist {gone}")
check(not [f for p, _, fs in os.walk(DOCS) for f in fs if os.path.getsize(os.path.join(p, f)) > 50 * 2 ** 20], "no file above 50 MB")
years = {y["year"]: y for y in O["years"]}
check(len(years) == len(O["years"]) >= 20, f"official figures for {len(years)} years")
print("\n" + (f"{fails} failed" if fails else "all passed"))
sys.exit(bool(fails))
