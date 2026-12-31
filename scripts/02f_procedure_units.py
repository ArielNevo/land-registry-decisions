"""The units the procedures tab works with: every numbered section of the book, cancelled ones included, and every notice or directive.

Output: data/proc/units.jsonl  one row per unit:
  id, num, title, path (titles of the parents), chapter, text, status (valid | cancelled | pointer), refs (sections it points to), src (book | update),
  date, url, files
"""
import importlib.util
import json
import os
import re
import sys

from lxml import html as LH

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import cleantext  # noqa: E402

spec = importlib.util.spec_from_file_location("rules", os.path.join(ROOT, "scripts", "02c_rules_laws.py"))
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)
OUT = os.path.join(ROOT, "data", "proc")
NUM = r"\d{1,2}(?:\.\d{1,3}){1,4}"
# "סעיף 2.2.24.2", "סעיפים 1.1.6, 1.1.44 ו-1.1.45", "נוהל 4.1.12": a section of this book, not a section of a statute (those have no dots)
REF = re.compile(r"(?<![\d./])(" + NUM + r")(?![\d/]|\.\d)")
CUE = re.compile(r"(?:סעי(?:ף|פים)|ס'|ר'|רא[הו]?|נוהל|נהלים|נספח)[^\n]{0,45}$")       # a bare "1.4.15" is usually a date
SKIP = re.compile(r"smart-registration|guide221026|sign-verify|editions|work-shop|18-03-2021|tabu-30-10|Disclaimer", re.I)
LETTER = re.compile(r"^(?:משרד המשפטים.*Justice.*|מען למכתבים.*|.*Registry Land National.*|טל(?:פון)?\s*'?\s*:.*|_+|בברכה,?|בכבוד רב,?)$")


def book():
    src = json.load(open(os.path.join(ROOT, "data", "sources", "procedures.json"), encoding="utf-8"))
    toc = [(a.strip("."), R.clean(t).strip(" .")) for a, t in src["toc"]]
    names, order = {}, {}
    for i, (a, t) in enumerate(toc):
        names.setdefault(a, t)
        order[a] = i
    # numbering slips on the official page: the heading of 2.4 is marked 4.2 in the table of contents
    names["2.4"], names["4.2"] = "רישום פסקי דין וצווים", "תיקון צו בית משותף"
    # the table of contents leaves out "סוגי הביטול", so its titles for 4.3.2-4.3.4 belong to the next section
    names.update({"4.3.2": "סוגי הביטול", "4.3.3": "ביטול צו רישום בית משותף בהסכמת כל בעלי הזכויות",
                  "4.3.4": "ביטול צו רישום בית משותף שאינו ראוי עוד להרשם בפנקס הבתים המשותפים/ מכח פסק דין"})
    units, dates = [], set()
    for chap in src["html"]:
        doc = LH.fromstring("<div>" + chap + "</div>")
        cont = {}
        for a in doc.iter("a"):
            i = (a.get("id") or "").strip().strip(".")
            if not re.fullmatch(r"\d+(?:\.\d+){0,4}", i):
                continue
            e = a
            while e.getparent() is not None and e.tag != "li":
                e = e.getparent()
            cont.setdefault(e, []).append(i)
        boxes = set(cont)
        for e, ids in cont.items():
            body = R.text_of(e, stop=boxes - {e})
            i = ids[0]
            hrefs = [x.get("href") for x in e.iter("a") if x.get("href")]
            own = []
            for x in e.iter("a"):                                 # only links that sit in this section's own text
                p = x
                while p is not None and p not in boxes:
                    p = p.getparent()
                if p is e and x.get("href"):
                    own.append((re.sub(r"\s+", " ", x.text_content()).strip(), x.get("href")))
            first, _, rest = body.partition("\n")
            title = re.sub(r"^\s*[\d.]+\s*", "", names.get(i) or first[:120]).strip(" .:")
            plain = lambda t: re.sub(r"[^א-תa-zA-Z0-9]", "", t)
            f = re.sub(r"^\s*[\d.]+\s*", "", first)
            body = rest if plain(f) == plain(title) else (f[len(title):].strip(" .:-") + "\n" + rest if f.startswith(title) else f + "\n" + rest)
            body = body.strip()
            if title.endswith("בוטל") and not body:
                title, body = title[:-4].strip(" ."), "בוטל."
            refs = [h[1:].strip(".") for _, h in own if h.startswith("#")] + [m.group(1) for m in REF.finditer(body) if CUE.search(body[:m.start()]) and not re.search(r"(?:מיום|ביום|עד|לפני|אחרי|שלאחר)\s*$", body[:m.start()])]
            parents = [names.get(".".join(i.split(".")[:k]), "") for k in range(1, len(i.split(".")))]
            short = len(body) < 90
            status = "cancelled" if short and re.search(r"(?:^|\n)\s*(?:בוטל|נמחק)\b", body) else "pointer" if short and re.match(r"ר'|ראו? ", body) else "valid" if body else "heading"
            units.append({"id": "p-" + i.replace(".", "-"), "num": i, "title": title, "path": [p for p in parents if p], "text": body, "status": status,
                          "raw_refs": refs, "links": [[t, h] for t, h in own if h.startswith("http")], "src": "book", "url": f"{R.PROC_URL}#{i}", "date": None})
    nums = {u["num"] for u in units}
    for u in units:
        seen, good, bad = {u["num"]}, [], []
        for r in u.pop("raw_refs"):
            if r in seen:
                continue
            seen.add(r)
            (good if r in nums else bad).append(r)
        u["refs"], u["bad_refs"] = good, bad
    units.sort(key=lambda u: [int(x) for x in u["num"].split(".")])
    return units


def issued(r):
    """The page of an update keeps the day it was first opened. When its address names the day of the last change (…28102026), that day is the date."""
    m, u = re.search(r"(\d{2})-?(\d{2})-?(20\d{2})$", r["id"]), r.get("updated") or ""
    return u if m and u[:10] == f"{m[3]}-{m[2]}-{m[1]}" else r["date"]


def updates(nums):
    out = []
    for r in json.load(open(os.path.join(ROOT, "data", "sources", "news.json"), encoding="utf-8")):
        parts = [x for x in (r["lead"] if r["lead"] != r["title"] else "", r["body"]) if x]
        for f in r["files"]:
            if not f["ok"] or not f["local"].endswith(".pdf") or SKIP.search(f["local"] + f["url"]):
                continue
            base = os.path.splitext(os.path.basename(f["local"]))[0]
            tr = os.path.join(ROOT, "data", "sources", "transcribed", base + ".txt")
            if os.path.exists(tr):
                t = open(tr, encoding="utf-8").read().strip()
                f["how"] = "transcribed"                      # a scan, typed from the page images
            else:
                t = cleantext.pdf_clean(os.path.join(ROOT, f["local"]))[0]
                f["how"] = "text"
            t = re.sub(r"^משרד המשפטים\s+Justice of Ministry\s*", "", t)
            t = re.sub(r"\s*מען למכתבים:[^\n]*", "", t)
            t = "\n".join(x for x in t.split("\n") if not LETTER.match(x.strip()))
            if len(t) < 80:
                f["how"] = "scan"
                continue
            parts.append(("[" + f["name"] + "]\n" if len(r["files"]) > 1 else "") + t.strip())
        text = "\n".join(parts).strip()
        refs = []
        for m in REF.finditer(text):
            if CUE.search(text[:m.start()]) and m.group(1) in nums and m.group(1).count(".") >= 2 and m.group(1) not in refs:
                refs.append(m.group(1))
        out.append({"id": r["id"], "num": None, "title": r["title"], "path": [], "text": text, "status": "update", "src": "update", "date": issued(r), "updated": r["updated"],
                    "url": r["url"], "links": [[f["name"], f["url"]] for f in r["files"] if f["ok"]], "refs": refs, "bad_refs": []})
    return out


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    B = book()
    U = updates({u["num"] for u in B})
    with open(os.path.join(OUT, "units.jsonl"), "w", encoding="utf-8") as fh:
        for u in B + U:
            fh.write(json.dumps(u, ensure_ascii=False) + "\n")
    from collections import Counter
    print("book", len(B), Counter(u["status"] for u in B), "refs", sum(len(u["refs"]) for u in B), "refs to missing sections", [(u["num"], u["bad_refs"]) for u in B if u["bad_refs"]])
    print("updates", len(U), "chars", sum(len(u["text"]) for u in U), "empty", [u["id"] for u in U if len(u["text"]) < 60])
    print("chapters", Counter(u["num"].split(".")[0] for u in B), {c: sum(len(u["text"]) for u in B if u["num"].split(".")[0] == c) for c in "123456"})
