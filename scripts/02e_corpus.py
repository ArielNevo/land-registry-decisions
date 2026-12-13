"""Merge the five sources into data/corpus.jsonl, one record per searchable item, in the order the site uses.

The order is fixed here once: dated rulings and appeals (newest first), then procedures, laws and activity reports.
docs/data/decisions.json, the search index and the passage vectors all refer to records by their position in it.
"""
import gzip
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data")
LABEL = {"verdicts": "פסקי דין והחלטות של המפקחים", "appeals": "החלטות בעררים", "procedures": "נהלי רישום והסדר",
         "laws": "חוקים, תקנות ופקודות", "reports": "דוחות פעילות"}


def rows(name):
    p = os.path.join(D, name + ".jsonl")
    return [json.loads(l) for l in open(p, encoding="utf-8")] if os.path.exists(p) else []


def bmp(t):
    return re.sub(r"[^\u0000-￿]", "", (t or "").replace("‏", "").replace("‎", "").replace("‫", "").replace("‬", "")).strip()


def opening(t, n=260):
    t = re.sub(r"\s+", " ", t)
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "…"


def main():
    out = []
    for r in rows("decisions"):
        head, body = bmp(r["head"]), bmp(r["body"])
        text = (head + "\n" + body) if head else body
        out.append({"id": r["id"], "aliases": r.get("aliases", []), "source": r["source"], "kind": r["kind"] or "החלטה או פסק דין", "kind_source": r["kind_source"],
                    "title": r["title"], "parties": r["parties"], "parties_source": r["parties_source"], "lawyers": r["lawyers"], "date": r["date"], "signed": r["signed"], "year": r["year"],
                    "case_no": r["case_no"], "office": r["office"] or "", "decider": r["decider"] or "", "city": r["city"], "street": r["street"], "block": r["block"], "plot": r["plot"],
                    "outcome": r["outcome"], "outcome_source": r["outcome_source"], "summary": r["summary"], "summary_kind": r["summary_kind"], "official_summary": r["official_summary"],
                    "text": text, "body_start": len(head) + 1 if head else 0, "url": r["url"], "pages": r["pages"], "size": r["size"], "has_file": r["has_file"], "ocr": bool(r["info"].get("ocr")), "crumb": ""})
    out.sort(key=lambda r: (r["date"] or "", r["id"]), reverse=True)
    blank = {"aliases": [], "kind_source": "", "parties": ["", ""], "parties_source": "", "lawyers": "", "office": "", "decider": "", "city": "", "street": "", "block": None, "plot": None,
             "outcome": "", "outcome_source": "", "official_summary": "", "body_start": 0, "pages": None, "size": None, "has_file": True, "ocr": False}
    for r in rows("procedures"):
        t = bmp(r["text"])
        out.append({**blank, "id": r["id"], "source": "procedures", "kind": "נוהל", "title": r["title"], "date": None, "year": None, "case_no": r["num"], "summary": opening(t),
                    "summary_kind": "תחילת הנוהל", "text": t, "url": r["url"], "crumb": r["crumb"]})
    for r in rows("laws"):
        t = bmp(r["text"])
        out.append({**blank, "id": r["id"], "source": "laws", "kind": "חקיקה", "title": f"{r['law']}, {r['title']}", "date": None, "year": None, "case_no": r["num"], "summary": opening(t),
                    "summary_kind": "תחילת הסעיף", "text": t, "url": r["url"], "crumb": r["crumb"], "law": r["law"]})
    for r in rows("reports"):
        t = bmp(r["text"])
        out.append({**blank, "id": r["id"], "source": "reports", "kind": "דוח פעילות", "title": r["title"], "date": None, "year": r["year"], "case_no": "", "summary": r.get("summary") or opening(t),
                    "summary_kind": "תחילת הדוח", "text": t, "url": r["url"], "crumb": "", "pages": r.get("pages"), "size": r.get("size")})
    for r in out:
        r["source_label"] = LABEL[r["source"]]
    assert len({r["id"] for r in out}) == len(out), "ids are not unique"
    with open(os.path.join(D, "corpus.jsonl"), "w", encoding="utf-8") as fh:
        for r in out:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    # the repo holds this copy; the plain file is rebuilt from it or from the sources
    with open(os.path.join(D, "corpus.jsonl"), "rb") as src, open(os.path.join(D, "corpus.jsonl.gz"), "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as gz:
        shutil.copyfileobj(src, gz)
    n = {}
    for r in out:
        n[r["source"]] = n.get(r["source"], 0) + 1
    print("corpus", len(out), n, "chars", sum(len(r["text"]) for r in out))


if __name__ == "__main__":
    main()
