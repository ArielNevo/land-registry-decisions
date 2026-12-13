"""Split the procedures book and the statutes into searchable items.

Procedures: data/sources/procedures.json (six chapters of https://www.gov.il/he/pages/legal-info-1) → one item per
            numbered procedure, deep-linked to its anchor on the official page.
Statutes  : raw/laws/*.json (Hebrew Wikisource) → one item per section, deep-linked to the section.
Output    : data/procedures.jsonl, data/laws.jsonl
"""
import glob
import json
import os
import re

from lxml import html as LH

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROC_URL = "https://www.gov.il/he/pages/legal-info-1"
WS = re.compile(r"[ \t\xa0‎‏]+")


def clean(t):
    t = WS.sub(" ", t.replace("⁠", "").replace("\xad", ""))
    return re.sub(r"\s*\n\s*", "\n", t).strip()


BLOCK = {"li", "p", "div", "tr", "h1", "h2", "h3", "h4", "h5", "ul", "ol", "table", "br"}


def text_of(el, stop=None):
    """text with a line break before every block element; subtrees in `stop` are skipped"""
    out = []

    def walk(e):
        if stop is not None and e is not el and e in stop:
            return
        if not isinstance(e.tag, str):
            if e.tail:
                out.append(e.tail)
            return
        if e.tag in ("style", "script", "img"):
            if e.tail:
                out.append(e.tail)
            return
        if e is not el and e.tag in ("td", "th"):                     # one line per table row, cells divided by " | "
            row = e.getparent()
            if any(c.tag in ("td", "th") for c in e.itersiblings(preceding=True)):
                out.append(" | ")
            inner = re.sub(r"\s+", " ", text_of(e, stop)).strip() if len(row) > 1 and not e.findall(".//table") else text_of(e, stop)
            out.append(inner)
            return
        if e.tag in BLOCK:
            out.append("\n")
        if e.text:
            out.append(e.text)
        for c in e:
            walk(c)
            if stop is not None and c in stop and c.tail:
                out.append(c.tail)
        if e is not el and e.tail:
            out.append(e.tail)
    walk(el)
    return clean("".join(out))


def procedures():
    src = json.load(open(os.path.join(ROOT, "data", "sources", "procedures.json"), encoding="utf-8"))
    names = {}
    for a, t in src["toc"]:                    # gov.il reuses two anchors for other sections (1.1.54 for 1.5.54, 4.2 for 2.4): the first use is the right one
        names.setdefault(a.strip("."), clean(t))
    names.update({"4.2": "תיקון צו בית משותף", "2.4": "רישום פסקי דין וצווים"})   # here the wrong one comes first
    # the table of contents leaves out "סוגי הביטול", so its titles for 4.3.2-4.3.4 belong to the next section
    names.update({"4.3.2": "סוגי הביטול", "4.3.3": "ביטול צו רישום בית משותף בהסכמת כל בעלי הזכויות",
                  "4.3.4": "ביטול צו רישום בית משותף שאינו ראוי עוד להרשם בפנקס הבתים המשותפים/ מכח פסק דין"})
    rows = []
    for chap_html in src["html"]:
        doc = LH.fromstring("<div>" + chap_html + "</div>")
        anchors = []
        for a in doc.iter("a"):
            i = (a.get("id") or "").strip().strip(".")
            if re.fullmatch(r"\d+(?:\.\d+){0,4}", i):
                anchors.append((i, a))
        # container of a procedure = the closest <li> (or the chapter root)
        cont = {}
        for i, a in anchors:
            e = a
            while e.getparent() is not None and e.tag != "li":
                e = e.getparent()
            cont.setdefault(e, []).append(i)
        boxes = set(cont)
        for e, ids in cont.items():
            i = ids[0]
            body = text_of(e, stop=boxes - {e})
            rows.append({"num": i, "body": body, "also": ids[1:]})
    out, seen = [], set()
    for r in rows:
        i = r["num"]
        if i in seen:
            continue
        seen.add(i)
        title = names.get(i) or r["body"].split("\n")[0][:120]
        parents = [names.get(".".join(i.split(".")[:k]), "") for k in range(1, len(i.split(".")))]
        title = re.sub(r"^\s*[\d.]+\s*", "", title).strip(" .:")
        first, _, rest = r["body"].partition("\n")          # "1.1. <title>": the list number and the title repeated
        plain = lambda t: re.sub(r"[^א-תa-zA-Z0-9]", "", t)
        f = re.sub(r"^\s*[\d.]+\s*", "", first)
        body = rest if plain(f) == plain(title) else (f[len(title):].strip(" .:-") + "\n" + rest if f.startswith(title) else f + "\n" + rest)
        body = body.strip()
        out.append({"id": "p-" + i.replace(".", "-"), "num": i, "title": title, "crumb": " › ".join(p.strip(" .") for p in parents if p),
                    "chapter": names.get(i.split(".")[0], "").strip(" ."), "text": body, "url": f"{PROC_URL}#{i}", "updated": src["updated"]})
    heads = [r["num"] for r in out if len(r["text"]) < 40]      # chapter / section headings without text of their own
    out = [r for r in out if len(r["text"]) >= 40]
    print("headings without text:", len(heads))
    out.sort(key=lambda r: [int(x) for x in r["num"].split(".")])
    missing = [k for k in names if k not in seen]
    return out, missing


def laws():
    out = []
    for path in sorted(glob.glob(os.path.join(ROOT, "raw", "laws", "[0-9][0-9].json"))):
        src = json.load(open(path, encoding="utf-8"))
        key = os.path.basename(path)[:2]
        doc = LH.fromstring(src["html"])
        root = doc.xpath('//*[@id="law-content"]')[0]
        law = clean(root.xpath('.//h1')[0].text_content())
        part = sub = ""
        cur, items, pending = None, [], None
        for el in root.iter():
            if not isinstance(el.tag, str):
                continue
            cl = el.get("class") or ""
            if el.tag == "h2" and "law-section" in cl:
                part, sub = clean(el.text_content()), ""
            elif el.tag == "h3":
                sub = clean(el.text_content())
            elif el.tag == "div" and re.match(r"law-number(?:\s|$)", cl):
                cur = {"num": clean(el.text_content()).strip(" ."), "anchor": (el.get("id") or "").replace("_", "_"), "desc": "", "text": "", "part": part, "sub": sub}
                items.append(cur)
            elif el.tag == "div" and cl == "law-desc" and cur is not None and not cur["desc"]:
                cur["desc"] = clean(el.text_content()).split("[")[0].strip()
            elif el.tag == "div" and cl == "law-main" and cur is not None and not cur["text"]:
                t = text_of(el)
                cur["text"] = re.sub(r"\n(\([^)\n]{1,4}\))\n", r"\n\1 ", "\n" + t).strip()
        n = 0
        for it in items:
            if len(it["text"]) < 15:
                continue
            n += 1
            lname, word = law, "סעיף"
            if key == "01" and it["anchor"].startswith("תוספת_פרט"):
                lname = "התקנון המצוי (התוספת לחוק המקרקעין)"
            elif it["anchor"].startswith("תוספת"):
                word = it["part"].split(" – ")[0] + (", " + it["sub"].split(":")[0] if it["sub"] else "") + ", פרט"
            elif lname.startswith("תקנות"):
                word = "תקנה"
            out.append({"id": f"l-{key}-{n}", "law": lname, "num": it["num"], "anchor": it["anchor"], "title": f"{word} {it['num']}".strip() + (f": {it['desc']}" if it["desc"] else ""),
                        "crumb": " › ".join(x for x in (it["part"], it["sub"]) if x), "text": it["text"],
                        "url": src["url"] + ("#" + it["anchor"] if it["anchor"] else ""), "revid": src["revid"], "listed": src["listed"]})
        print(key, law, "sections", n, "chars", sum(len(i["text"]) for i in items))
    return out


if __name__ == "__main__":
    P, missing = procedures()
    print("procedures", len(P), "toc entries without an anchor:", len(missing), missing[:10], "chars", sum(len(p["text"]) for p in P), "short", sum(len(p["text"]) < 60 for p in P))
    L = laws()
    for name, rows in (("procedures", P), ("laws", L)):
        with open(os.path.join(ROOT, "data", name + ".jsonl"), "w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    print("law sections", len(L))
