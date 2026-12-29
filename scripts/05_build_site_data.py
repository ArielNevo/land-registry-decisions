"""Export the data the static website needs into docs/data/.

  decisions.json  one light record per document, in the corpus order (search index and vectors use the same order)
  more.json       what only the open document needs: similar documents, keywords, full summary, provenance
  topics.json     topic communities (GraphRAG layer)
  graph.json      semantic map layout + edges, issue co-occurrence network
  stats.json      counts and "did you know" insights, all computed here from the data
  quality.json    field coverage and how every field was derived
  decisions.csv   metadata for spreadsheets
The texts themselves are written by 05b_build_index.py, one file per document.
"""
import csv
import json
import os
import re
from collections import Counter, defaultdict

import networkx as nx
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAG = os.path.join(ROOT, "rag")
OUT = os.path.join(ROOT, "docs", "data")
JUST = {"התקבלה", "התקבלה בחלקה"}
CLASSIFIED = {"התקבלה", "התקבלה בחלקה", "נדחתה"}
CUT = 420                       # summaries are cut here in the light file; the open document shows the whole one


def pct(a, b):
    return round(100 * a / b) if b else 0


def load(*p):
    return json.load(open(os.path.join(*p), encoding="utf-8"))


def dump(name, obj, **kw):
    kw = kw or {"separators": (",", ":")}
    json.dump(obj, open(os.path.join(OUT, name), "w", encoding="utf-8"), ensure_ascii=False, **kw)


CASE_ONLY = re.compile(r"^תיק \S+ · לשכת ")


def subject(r, issues):
    """A ruling published without the parties' names used to be listed as "תיק 7/337/2018 · לשכת נתניה". Its title is taken from the
    authority's own summary (first sentence, cut at a word), or from its issues when there is no usable summary. The case number stays beside it."""
    s = re.sub(r"\s+", " ", r["official_summary"] or "").strip(" .;,")
    s = re.split(r"(?<=[א-ת\"')])[.;](?:\s|$)|\?(?=\s)", s)[0].strip(" ,") + ("?" if re.match(r"(?:האם|על מי|מי|מה|כיצד|מתי) ", s) else "") if s else ""
    s = re.sub(r"\s*,\s*", ", ", s).replace("??", "?")
    letters = re.sub(r"[^א-ת]", "", s)
    names = r["decider"] and all(w in s for w in r["decider"].split())                  # "147/09 נתניה <supervisor>": a file name, not a summary
    if len(letters) < 8 or names or re.match(r"(?:תיק|תביעה מס)\s*\d", s) or re.search(r"\(להלן", s[:110]) or re.search(r" (?:כנגד|נגד|של|על|את|עם)$", s):
        s = " · ".join(issues[:2])
    if len(s) > 110:
        cut = s[:110]
        k = max(cut.rfind(", "), cut.rfind(" - "))
        s = cut[:k] if k > 55 else cut[:cut.rfind(" ")] + "…"
    return s or r["title"]


def main():
    os.makedirs(OUT, exist_ok=True)
    rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
    LAW = {}                    # section number of the Land Law -> record id
    for l in open(os.path.join(ROOT, "data", "laws.jsonl"), encoding="utf-8"):
        r = json.loads(l)
        if r["id"].startswith("l-01-") and not r.get("anchor", "").startswith("תוספת"):
            LAW.setdefault(r["num"], r["id"])
    tags, similar, comms = load(RAG, "doc_tags.json"), load(RAG, "similar.json"), load(RAG, "communities.json")
    layout, cites, quality = load(RAG, "layout.json"), load(RAG, "cites.json"), load(ROOT, "data", "quality.json")
    pos = {r["id"]: i for i, r in enumerate(rows)}
    by_id = {r["id"]: r for r in rows}

    # Relative similarity: thresholds from the distribution of all neighbour similarities, so labels mean
    # "unusually close for this archive" rather than raw cosine, which is high for everything.
    allsims = np.array([s for v in similar.values() for _, s in v[:6]])
    p_hi, p_mid = np.percentile(allsims, 80), np.percentile(allsims, 40)

    decisions, more = [], {}
    for r in rows:
        t = tags[r["id"]]
        s = r["summary"] or ""
        if CASE_ONLY.match(r["title"]):
            r["title"] = subject(r, t["issues"])
        d = {"id": r["id"], "src": r["source"], "kind": r["kind"], "title": r["title"], "case": re.sub(r"\s+עו?\"ד\s.*$", "", r["case_no"] or ""), "date": r["date"] or "",
             "year": r["year"], "office": r["office"], "decider": r["decider"], "city": r["city"], "outcome": r["outcome"] if r["source"] in ("verdicts", "appeals") else "",
             "summary": s if len(s) <= CUT else s[:s.rfind(" ", 0, CUT)] + "…", "sk": r["summary_kind"], "crumb": r["crumb"],
             "issues": t["issues"], "laws": t["laws"], "topic": t["community"], "url": r["url"], "pages": r["pages"], "law": r.get("law", ""),
             "who": "; ".join(x for x in (*r["parties"], r["lawyers"]) if x), "n": len(r["text"]),
             "sec": sorted(pos[x] for x in cites.get(r["id"], {}) if x in pos)}
        decisions.append({k: v for k, v in d.items() if v not in ("", None, [], 0) or (k == "topic" and v == 0)})
        m = {"similar": [[o, 2 if w >= p_hi else 1 if w >= p_mid else 0] for o, w in similar[r["id"]][:6] if o in by_id], "kw": t["keywords"],
             "aliases": r["aliases"], "parties": r["parties"] if any(r["parties"]) else [], "lawyers": r["lawyers"], "street": r["street"],
             "block": r["block"], "plot": r["plot"], "signed": r.get("signed"), "out_src": r["outcome_source"] if r["source"] in ("verdicts", "appeals") else "", "has_file": r["has_file"], "ocr": r.get("ocr", False),
             "summary": s if len(s) > CUT else "", "official": r["official_summary"] if r["official_summary"] != s else "", "body": r["body_start"]}
        more[r["id"]] = {k: v for k, v in m.items() if v not in ("", None, [], 0)}
    dump("decisions.json", decisions)
    dump("more.json", more)
    topics = [{k: c.get(k) for k in ("id", "label", "blurb", "auto_label", "keywords", "size", "years", "offices", "outcomes", "top_issues", "representative")} for c in comms]
    dump("topics.json", topics)

    # ---- semantic map + centrality ("leading rulings": most connected in the similarity graph)
    G = nx.Graph()
    for d, sims in similar.items():
        for o, s in sims[:8]:
            if d in layout and o in layout:
                G.add_edge(d, o, weight=s)
    pr = nx.pagerank(G, weight="weight")
    edges = sorted({tuple(sorted((d, o))) for d, sims in similar.items() for o, s in sims[:2] if s >= p_mid and d in layout and o in layout})
    centroids = {}
    for c in comms:
        pts = [layout[d] for d in c["members"] if d in layout]
        centroids[c["id"]] = [round(float(np.median([p[k] for p in pts])), 4) for k in (0, 1)]

    core = [r for r in rows if r["source"] == "verdicts"]
    both = [r for r in rows if r["source"] in ("verdicts", "appeals")]
    # ---- issue co-occurrence network
    issue_docs = defaultdict(set)
    for r in both:
        for i in tags[r["id"]]["issues"]:
            issue_docs[i].add(r["id"])
    names = [i for i, ds in issue_docs.items() if len(ds) >= 5]
    IN = nx.Graph()
    IN.add_nodes_from(names)
    for a in range(len(names)):
        for b in range(a + 1, len(names)):
            A, B = issue_docs[names[a]], issue_docs[names[b]]
            inter = len(A & B)
            if inter >= 8 and inter / min(len(A), len(B)) >= .12:
                IN.add_edge(names[a], names[b], w=inter, j=inter / len(A | B))
    ipos = nx.circular_layout(IN) if not nx.is_connected(IN) else nx.kamada_kawai_layout(IN, weight=None)
    xs, ys = [p[0] for p in ipos.values()], [p[1] for p in ipos.values()]
    # push circles and their labels apart, in the pixel frame charts.js draws in (760 x 520)
    big = max(len(v) for v in issue_docs.values())
    box = {i: [(ipos[i][0] - min(xs)) / ((max(xs) - min(xs)) or 1) * 760, (ipos[i][1] - min(ys)) / ((max(ys) - min(ys)) or 1) * 520,
               max(7 + 30 * (len(issue_docs[i]) / big) ** .5, len(i) * 3.7) + 5, 7 + 30 * (len(issue_docs[i]) / big) ** .5] for i in names}
    for _ in range(900):
        moved = False
        for x in range(len(names)):
            for y in range(x + 1, len(names)):
                A, B = box[names[x]], box[names[y]]
                top, low = (A, B) if A[1] <= B[1] else (B, A)
                ox, oy = A[2] + B[2] - abs(A[0] - B[0]), (top[1] + top[3] + 24) - (low[1] - low[3])
                if ox > 0 and oy > 0:
                    moved = True
                    if ox < oy:
                        d = (ox / 2 + .5) * (1 if A[0] >= B[0] else -1) * .5
                        A[0] += d; B[0] -= d
                    else:
                        low[1] += oy / 4 + .25; top[1] -= oy / 4 + .25
        for b in box.values():
            b[0], b[1] = min(760, max(0, b[0])), min(520, max(0, b[1]))
        if not moved:
            break
    ipos = {i: (b[0] / 760, b[1] / 520) for i, b in box.items()}
    xs, ys = [0, 1], [0, 1]
    norm = lambda v, lo, hi: round(float((v - lo) / ((hi - lo) or 1)), 4)
    out = lambda ids, kinds: sum(1 for d in ids if by_id[d]["outcome"] in kinds)
    issue_net = {"nodes": [{"id": i, "n": len(issue_docs[i]), "cls": out(issue_docs[i], CLASSIFIED), "just": pct(out(issue_docs[i], JUST), out(issue_docs[i], CLASSIFIED)),
                            "x": norm(ipos[i][0], min(xs), max(xs)), "y": norm(ipos[i][1], min(ys), max(ys))} for i in names],
                 "edges": [[a, b, e["w"]] for a, b, e in IN.edges(data=True)]}
    dump("graph.json", {"pos": [[pos[d], round(x, 4), round(y, 4)] for d, (x, y) in layout.items()], "edges": [[pos[a], pos[b]] for a, b in edges],
                        "centroids": centroids, "issues": issue_net})

    # ---- statistics
    cls = [r for r in core if r["outcome"] in CLASSIFIED]
    just = [r for r in cls if r["outcome"] in JUST]
    issue_c = Counter(i for r in core for i in tags[r["id"]]["issues"])
    by_src = Counter(r["source"] for r in rows)
    by_year = Counter(r["year"] for r in both if r["year"])
    by_office = Counter(r["office"] for r in core if r["office"])
    by_city = Counter(r["city"] for r in core if r["city"])
    sec_c = Counter(x for r in both for x in cites.get(r["id"], {}))
    leading = [d for d in sorted(pr, key=lambda d: -pr[d]) if by_id[d]["source"] == "verdicts" and len(by_id[d]["text"]) > 3000][:8]
    longest = max((r for r in core if r["pages"]), key=lambda r: r["pages"])
    n_iss = lambda i: sum(1 for r in both if i in tags[r["id"]]["issues"])
    sec = lambda i: sec_c.get(i, 0)
    appeals = [r for r in rows if r["source"] == "appeals"]
    years = sorted(by_year)
    files = load(ROOT, "data", "files.json") if os.path.exists(os.path.join(ROOT, "data", "files.json")) else {}
    pages = sum(r["pages"] or 0 for r in both)
    note = "מתוך פסקי הדין וההחלטות שפורסמו ושהתוצאה זוהתה בהם. זה אינו שיעור ההצלחה של כלל התביעות."
    off = load(OUT, "official.json") if os.path.exists(os.path.join(OUT, "official.json")) else None

    ins = [
        {"icon": "⚖️", "big": f"{len(both):,}", "text": f"פסקי דין והחלטות של המפקחים על רישום מקרקעין ושל הממונה על המרשם נמצאים במאגר, משנת {years[0]} ועד {years[-1]}.", "f": {"src": ["verdicts", "appeals"]}},
        {"icon": "🏢", "big": f"{issue_c.most_common(1)[0][1]:,}", "text": f"פסקי דין והחלטות עוסקים ב\"{issue_c.most_common(1)[0][0]}\", הסוגיה השכיחה ביותר במאגר.", "f": {"issue": [issue_c.most_common(1)[0][0]]}},
        {"icon": "📜", "big": f"{sec(LAW["58"]):,}", "text": "פסקי דין והחלטות מזכירים את סעיף 58 לחוק המקרקעין: כל בעל דירה משתתף בהוצאות הרכוש המשותף, לפי חלקו.", "doc": LAW["58"]} if sec(LAW["58"]) else None,
        {"icon": "🔑", "big": "סעיף 125", "text": "לחוק המקרקעין: במקרקעין מוסדרים, הרישום בפנקס הוא ראיה חותכת לתוכנו.", "doc": LAW["125"]},
        {"icon": "✅", "big": f"{pct(len(just), len(cls))}%", "text": f"מהתביעות שהוכרעו לגופן בפסקי הדין שבמאגר התקבלו במלואן או בחלקן ({len(just):,} מתוך {len(cls):,}).", "note": note, "f": {"outcome": ["התקבלה", "התקבלה בחלקה"]}} if cls else None,
        {"icon": "💧", "big": f"{n_iss('רטיבות, נזילות ותיקונים'):,}", "text": "פסקי דין והחלטות נוגעים לרטיבות, לנזילות ולתיקונים: מי אחראי, ומי משלם.", "f": {"issue": ["רטיבות, נזילות ותיקונים"]}},
        {"icon": "🏗️", "big": f"{n_iss('תמ\"א 38 וחיזוק מבנים'):,}", "text": "פסקי דין והחלטות עוסקים בתמ\"א 38 ובחיזוק מבנים מפני רעידות אדמה.", "f": {"issue": ["תמ\"א 38 וחיזוק מבנים"]}},
        {"icon": "🚗", "big": f"{n_iss('חניה'):,}", "text": "פסקי דין והחלטות דנים בחניה: ברכוש המשותף, בהצמדה או בחצר.", "f": {"issue": ["חניה"]}},
        {"icon": "🛗", "big": f"{n_iss('מעליות'):,}", "text": "פסקי דין והחלטות עוסקים במעליות: התקנה, הפעלה והשתתפות בעלות.", "f": {"issue": ["מעליות"]}},
        {"icon": "🐕", "big": f"{n_iss('מטרדים, רעש ובעלי חיים'):,}", "text": "פסקי דין והחלטות עוסקים ברעש, בריחות ובבעלי חיים בבית המשותף.", "f": {"issue": ["מטרדים, רעש ובעלי חיים"]}},
        {"icon": "🏙️", "big": by_office.most_common(1)[0][0], "text": f"היא הלשכה עם מספר פסקי הדין וההחלטות הגדול ביותר במאגר: {by_office.most_common(1)[0][1]:,}.", "f": {"office": [by_office.most_common(1)[0][0]]}},
        {"icon": "📄", "big": f"{longest['pages']} עמ'", "text": f"אורכו של פסק הדין הארוך ביותר במאגר, בתיק {longest['case_no']}.", "doc": longest["id"]},
        {"icon": "🧭", "big": f"{len(appeals)}", "text": "החלטות ניתנו בעררים לפי סעיף 121 לחוק המקרקעין, על החלטות של רשמי המקרקעין.", "f": {"src": ["appeals"]}},
        {"icon": "📘", "big": f"{by_src['procedures']}", "text": "נהלים מתוך קובץ נהלי הרישום וההסדר אפשר לחפש כאן, כל נוהל בנפרד ועם קישור למקומו בקובץ הרשמי.", "f": {"src": ["procedures"]}},
        {"icon": "🏛️", "big": f"{by_src['laws']:,}", "text": "סעיפי חוק ותקנות שמורים במאגר, ולכל סעיף רשימה של פסקי הדין שמצטטים אותו.", "f": {"src": ["laws"]}},
        {"icon": "🔗", "big": by_id[leading[0]]["case_no"], "text": f"הוא מספר התיק של פסק הדין שקרוב בתוכנו למספר הרב ביותר של פסקי דין אחרים במאגר.", "doc": leading[0]},
    ]
    if off:
        ins[2:2] = off.get("insights", [])
    ins = [i for i in ins if i and i["big"] not in ("0", "")]

    dump("stats.json", {
        "total": len(rows), "by_source": dict(by_src), "by_year": sorted(by_year.items()), "pages": pages,
        "by_office": by_office.most_common(), "by_city": by_city.most_common(25), "by_outcome": Counter(r["outcome"] for r in core).most_common(),
        "issues": issue_c.most_common(), "deciders": len({r["decider"] for r in both if r["decider"]}), "cities": len(by_city),
        "top_sections": [[pos[k], n] for k, n in sec_c.most_common(24)], "leading": leading, "insights": ins}, indent=1)

    # ---- the quality page
    cov = quality["verdicts"]
    n = len(core)
    dump("quality.json", {
        "listed": quality["listed"], "signed": quality["signed"], "unique": len(rows), "duplicates": quality["duplicates"], "coverage": cov, "by_source": dict(by_src),
        "with_text": sum(1 for r in both if len(r["text"]) > 200), "both": len(both), "missing_files": quality.get("files_missing", []),
        "issues_coverage": pct(sum(1 for r in both if tags[r["id"]]["issues"]), len(both)), "sections_coverage": pct(sum(1 for r in both if cites.get(r["id"])), len(both)),
        "outcome_source": Counter(r["outcome_source"] for r in core).most_common(), "core": n}, indent=1)

    L = {"verdicts": "פסק דין או החלטה של מפקח", "appeals": "החלטה בערר", "procedures": "נוהל", "laws": "חקיקה", "reports": "דוח פעילות"}
    with open(os.path.join(OUT, "decisions.csv"), "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["מזהה", "סוג מסמך", "סוג החלטה", "מספר", "תאריך", "כותרת", "לשכה", "מפקח או מחליט", "יישוב", "תוצאה", "מקור התוצאה", "סוגיות", "חקיקה", "נושא", "קישור למקור"])
        for r in rows:
            t = tags[r["id"]]
            w.writerow([r["id"], L[r["source"]], r["kind"], r["case_no"], r["date"], r["title"], r["office"], r["decider"], r["city"], r["outcome"], r["outcome_source"],
                        "; ".join(t["issues"]), "; ".join(t["laws"]), comms[t["community"]]["label"] if t["community"] is not None else "", r["url"]])
    print("site data (KB):", {f: os.path.getsize(os.path.join(OUT, f)) // 1024 for f in sorted(os.listdir(OUT)) if os.path.isfile(os.path.join(OUT, f))})
    for i in ins:
        print(" *", i["big"], i["text"])


if __name__ == "__main__":
    main()
