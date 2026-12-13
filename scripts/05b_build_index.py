"""Prebuild the full-text index the website searches (docs/js/engine.js reads it).

Why prebuilt: the texts hold tens of millions of characters. Sending them to every visitor and indexing them in the
browser would take ~100MB and freeze a phone; the finished index is a few megabytes and opens in about a second.

docs/data/index.bin   gzip: header, document lengths, vocabulary, postings (document gaps + frequencies)
docs/data/pos.bin     gzip: word positions, fetched only when someone searches an exact phrase
docs/data/t/<id>.txt  the text of each document, fetched when it is opened or quoted

Fields: 0 title · 1 head (summary, case number, parties, lawyers, tags) · 2 full text.
"""
import gzip
import json
import os
import re
import shutil
import struct
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "data")
NIQ = re.compile("[֑-ׇ]")
TOKEN = re.compile(r"[א-תa-z0-9]+(?:[\"'][א-ת]+)?")
FINAL = str.maketrans("ךםןףץ", "כמנפצ")


def normalize(s):                       # keep identical to normalize() in engine.js
    return re.sub("[־–]", " ", NIQ.sub("", s or "").replace("״", '"').replace("׳", "'")).lower()


def tokenize(s):
    return [t.replace('"', "").replace("'", "") for t in TOKEN.findall(normalize(s))]


def varint(buf, n):
    while n >= 128:
        buf.append(n & 127 | 128)
        n >>= 7
    buf.append(n)


def head_text(r, t):
    return " ".join(x for x in [r.get("official_summary") or r.get("summary") or "", r.get("case_no") or "", " ".join(t["keywords"]), " ".join(t["issues"]), " ".join(t["laws"]),
                                " ".join(r.get("parties") or []), r.get("lawyers") or "", r.get("office") or "", r.get("decider") or "", r.get("city") or "", r.get("street") or "",
                                f"גוש {r['block']}" if r.get("block") else "", f"חלקה {r['plot']}" if r.get("plot") else "", r.get("crumb") or "", r.get("kind") or ""] if x)


def main():
    rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
    tp = os.path.join(ROOT, "rag", "doc_tags.json")
    tags = json.load(open(tp, encoding="utf-8")) if os.path.exists(tp) else {}
    empty = {"keywords": [], "issues": [], "laws": []}
    tdir = os.path.join(OUT, "t")
    shutil.rmtree(tdir, ignore_errors=True)
    os.makedirs(tdir)
    post = defaultdict(dict)            # token -> {doc: [title?, head?, positions]}
    lens = []
    for d, r in enumerate(rows):
        with open(os.path.join(tdir, r["id"] + ".txt"), "w", encoding="utf-8") as fh:
            fh.write(r["text"])
        f = [tokenize(r["title"]), tokenize(head_text(r, tags.get(r["id"], empty))), tokenize(r["text"])]
        lens.append([len(x) for x in f])
        for fi in (0, 1):
            for t in f[fi]:
                post[t].setdefault(d, [0, 0, []])[fi] = 1
        for p, t in enumerate(f[2]):
            post[t].setdefault(d, [0, 0, []])[2].append(p)
    vocab = sorted(post, key=lambda t: (t.translate(FINAL), t))      # sorted by the folded form, for prefix ranges
    P, Q, plen, qlen = bytearray(), bytearray(), bytearray(), bytearray()
    for t in vocab:
        a, b, last = len(P), len(Q), -1
        m = post[t]
        varint(P, len(m))
        for d in sorted(m):
            ti, he, pos = m[d]
            varint(P, d - last - 1)
            varint(P, len(pos) << 2 | he << 1 | ti)
            last, pl = d, 0
            for p in pos:
                varint(Q, p - pl)
                pl = p
        varint(plen, len(P) - a)
        varint(qlen, len(Q) - b)
    words = "\n".join(vocab).encode()
    L = b"".join(struct.pack("<3I", *x) for x in lens)
    blob = struct.pack("<6I", 0x5AB01, len(rows), len(vocab), len(words), len(plen), len(P)) + L + words + bytes(plen) + bytes(P)
    pos = struct.pack("<2I", 0x5AB02, len(qlen)) + bytes(qlen) + bytes(Q)
    for name, b in (("index.bin", blob), ("pos.bin", pos)):
        with open(os.path.join(OUT, name), "wb") as fh:
            fh.write(gzip.compress(b, 9, mtime=0))
        print(name, "raw", round(len(b) / 1e6, 1), "MB, stored", round(os.path.getsize(os.path.join(OUT, name)) / 1e6, 1), "MB")
    print("documents", len(rows), "words", len(vocab), "text files MB", round(sum(len(r["text"].encode()) for r in rows) / 1e6))


if __name__ == "__main__":
    main()
