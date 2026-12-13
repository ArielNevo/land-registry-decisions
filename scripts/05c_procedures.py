"""Data of the procedures tab: units (sections + directives), their cards, the prepared answers and the structure findings.

In : data/proc/units.jsonl (02f), data/proc/analysis/*.json (cards, questions and directive analysis, written by a language model that read every
     section; every claim carries a verbatim quote), data/sources/proc_links.json
Out: docs/data/proc.json, proc-text.json, proc-index.bin (word index, same format as index.bin)
Every quote is compared with the source here; one that is not found stops the build.
"""
import collections
import glob
import gzip
import importlib.util
import json
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "data")
spec = importlib.util.spec_from_file_location("ix", os.path.join(ROOT, "scripts", "05b_build_index.py"))
IX = importlib.util.module_from_spec(spec)
spec.loader.exec_module(IX)

# shown under the question box; each has a prepared answer that rests on several sections
EXAMPLES = ["האדם שלטובתו רשומה הערת האזהרה נפטר. איך מוחקים את ההערה, או מעבירים אותה ליורשים?",
            "על הדירה שמתקנים יש משכנתה, עיקול והערת אזהרה. אפשר לתקן את צו הבית המשותף?",
            "חברה שרשומה בחו\"ל קונה נכס בישראל. מה צריך לצרף מעבר למסמכים הרגילים של חברה?",
            "אני רוצה להעביר דירה במתנה לבן שלי שהוא קטין. צריך אישור של בית משפט?"]


def norm(s):
    return re.sub(r"\s+", " ", s.replace("״", '"').replace("׳", "'").replace("–", "-").replace("־", "-").replace("\xa0", " ")).strip()


def write(name, obj):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    print(name, round(os.path.getsize(os.path.join(OUT, name)) / 1e3), "KB")


def build_index(units, cards, qa):
    """BM25 index over the units: title / plain-language card and the questions it answers / text"""
    asked = collections.defaultdict(list, {k: list(v) for k, v in json.load(open(os.path.join(ROOT, "data", "proc", "asks.json"), encoding="utf-8")).items()})
    for x in qa:
        for c in {c["u"] for p in x["a"] for c in p["c"]}:
            asked[c].append(x["q"])
    post, lens = collections.defaultdict(dict), []
    for d, u in enumerate(units):
        c = cards.get(u["id"], {})
        f = [IX.tokenize(u["title"]), IX.tokenize(" ".join([c.get("gist", ""), " ".join(u["path"]), " ".join(c.get("act", []) + c.get("who", []) + c.get("doc", [])), " ".join(asked[u["id"]])])), IX.tokenize(u["text"])]
        lens.append([len(x) for x in f])
        for fi in (0, 1):
            for t in f[fi]:
                post[t].setdefault(d, [0, 0, 0])[fi] = 1
        for t in f[2]:
            post[t].setdefault(d, [0, 0, 0])[2] += 1
    vocab = sorted(post, key=lambda t: (t.translate(IX.FINAL), t))
    P, plen = bytearray(), bytearray()
    for t in vocab:
        a, last, m = len(P), -1, post[t]
        IX.varint(P, len(m))
        for d in sorted(m):
            ti, he, n = m[d]
            IX.varint(P, d - last - 1)
            IX.varint(P, n << 2 | he << 1 | ti)
            last = d
        IX.varint(plen, len(P) - a)
    words = "\n".join(vocab).encode()
    blob = struct.pack("<6I", 0x5AB01, len(units), len(vocab), len(words), len(plen), len(P)) + b"".join(struct.pack("<3I", *x) for x in lens) + words + bytes(plen) + bytes(P)
    with open(os.path.join(OUT, "proc-index.bin"), "wb") as fh:
        fh.write(gzip.compress(blob, 9, mtime=0))
    print("proc-index.bin", round(os.path.getsize(os.path.join(OUT, "proc-index.bin")) / 1e3), "KB, words", len(vocab))


def main():
    units = [json.loads(l) for l in open(os.path.join(ROOT, "data", "proc", "units.jsonl"), encoding="utf-8")]
    by = {u["id"]: u for u in units}
    num = {u["num"]: u["id"] for u in units if u["num"]}
    cards, ups, qa, problems = {}, {}, [], []
    for p in sorted(glob.glob(os.path.join(ROOT, "data", "proc", "analysis", "*.json"))):
        d = json.load(open(p, encoding="utf-8"))
        for c in d.get("cards", []):
            cards[c["id"]] = c
        for x in d.get("updates", []):
            ups[x["id"]] = x
        for x in d.get("qa", []):
            qa.append({"q": x["q"], "alts": x["alts"], "k": x["kind"], "s": x["short"], "a": x["answer"], "v": x.get("caveat", []), "see": x.get("see", [])})
    texts = {u["id"]: norm(u["title"] + " " + u["text"]) for u in units}

    def check(cs, where):
        for c in cs:
            if c["u"] not in by or norm(c["q"]) not in texts[c["u"]]:
                problems.append((where, c["u"], c["q"][:80]))
            elif by[c["u"]]["status"] == "cancelled" and "unclear" not in where:
                problems.append((where, c["u"], "cites a cancelled section"))
    for c in cards.values():
        for x in c.get("unclear", []):
            check(x["c"], "unclear " + c["id"])
    for x in qa:
        for p in x["a"]:
            check(p["c"], "answer " + x["q"][:50])
        for p in x["v"]:
            check(p["c"], "caveat unclear " + x["q"][:50])
    missing = [u["id"] for u in units if u["status"] == "valid" and u["id"] not in cards]
    print("cards", len(cards), "missing", missing[:20], "| questions", len(qa), "complex", sum(x["k"] == "complex" for x in qa), "| updates", len(ups))
    if problems:
        for p in problems[:40]:
            print("PROBLEM", p)
        sys.exit("quotes or citations do not hold")

    back = collections.defaultdict(list)
    for u in units:
        for r in u["refs"]:
            back[num[r]].append(u["id"])
    touched = collections.defaultdict(list)
    for x in ups.values():
        for p in x["affects"]:
            touched[p].append(x["id"])
    links = {x["url"]: x for x in json.load(open(os.path.join(ROOT, "data", "sources", "proc_links.json"), encoding="utf-8"))}
    dead = set(json.load(open(os.path.join(ROOT, "data", "proc", "dead_links.json"), encoding="utf-8"))) if os.path.exists(os.path.join(ROOT, "data", "proc", "dead_links.json")) else set()
    rows = []
    for u in units:
        c = cards.get(u["id"]) or ups.get(u["id"]) or {}
        row = {"id": u["id"], "n": u["num"], "t": u["title"], "p": u["path"], "s": u["status"], "g": c.get("gist", ""), "act": c.get("act", []), "who": c.get("who", []), "doc": c.get("doc", []),
               "r": [num[r] for r in u["refs"]], "b": back[u["id"]], "see": [s for s in c.get("see", []) if s in by and s != u["id"]], "x": sorted(touched[u["id"]], key=lambda i: by[i]["date"], reverse=True),
               "l": [[t, h, 1 if h in dead else 0] for t, h in u["links"]], "url": u["url"], "len": len(u["text"])}
        if c.get("unclear"):
            row["u"] = c["unclear"]
        if u["bad_refs"]:
            row["br"] = [r for r in u["bad_refs"] if r.startswith("appendix")]
        if u["src"] == "update":
            row.update(dt=u["date"], ty=c.get("type"), fo=c.get("force"), fn=c.get("force_note", ""), ib=c.get("in_book"), bn=c.get("in_book_note", ""), af=c.get("affects", []))
        rows.append(row)
    book = [r for r in rows if r["n"]]
    real = [r for r in book if r["s"] != "heading"]
    facts = {"sections": len(real), "valid": sum(r["s"] == "valid" for r in real), "cancelled": sum(r["s"] == "cancelled" for r in real), "pointer": sum(r["s"] == "pointer" for r in real),
             "refs": sum(len(r["r"]) for r in real), "linked": sum(bool(r["r"] or r["b"]) for r in real), "see": sum(len(r["see"]) for r in real), "unclear": sum(bool(r.get("u")) for r in real), "links": len(links),
             "dead": len(dead), "updates": len(ups), "directives": sum(x["type"] == "הוראת נוהל" for x in ups.values()), "not_in_book": sum(x["type"] == "הוראת נוהל" and x["in_book"] in ("לא", "חלקית") and x["force"] == "בתוקף" for x in ups.values()),
             "chars": sum(r["len"] for r in real), "book_date": "-".join(reversed(json.load(open(os.path.join(ROOT, "data", "sources", "procedures.json"), encoding="utf-8"))["updated"].split("."))),
             "qa": len(qa), "complex": sum(x["k"] == "complex" for x in qa)}
    print(facts)
    examples = [x for x in EXAMPLES if any(q["q"] == x for q in qa)]
    assert len(examples) == len(EXAMPLES), "an example question has no prepared answer"
    write("proc.json", {"facts": facts, "examples": examples, "units": rows, "qa": qa})
    write("proc-text.json", {u["id"]: u["text"] for u in units if u["text"]})
    build_index(units, {**cards, **ups}, qa)


if __name__ == "__main__":
    main()
