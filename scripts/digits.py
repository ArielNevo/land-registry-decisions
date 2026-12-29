"""The digit a reader sees, not the one the PDF claims.

Some files carry fonts whose character table gives wrong digits: case 40/13 is stored as "51/24". The drawing of the glyph is
right, so every digit and number sign is recognised by its outline. data/glyph_shapes.json holds outline -> character for the
fonts of this archive: the character most files store for that outline, each one checked by eye on a contact sheet.
A font's own character list is not used, because in these files it can be wrong in the same way as the table.

Rebuild the list after new fonts appear: .venv/bin/python scripts/digits.py   (it prints every new outline, to be checked by eye)"""
import hashlib
import io
import json
import logging
import os
import re

import pymupdf
from fontTools.ttLib import TTFont

logging.getLogger("fontTools").setLevel(logging.CRITICAL)
pymupdf.TOOLS.set_subset_fontnames(True)                     # the trace gives font names with their subset prefix, as in the file
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB_PATH = os.path.join(ROOT, "data", "glyph_shapes.json")
LIB = json.load(open(LIB_PATH, encoding="utf-8")) if os.path.exists(LIB_PATH) else {}
SIGNS = set("0123456789.,:/%-+")
BY_EYE = {"f7383d1431e2": "0"}          # a bold zero that half of its files store as 1


def outlines(buf):
    """glyph id -> a short name of its drawing (None for an empty glyph); None when the font has no TrueType outlines"""
    f = TTFont(io.BytesIO(buf), lazy=True)
    if "glyf" not in f:
        return None
    order = [f"g{i}" for i in range(f["maxp"].numGlyphs)]      # the names in the file are not needed, and some lists are cut short
    f.setGlyphOrder(order)
    glyf = f["glyf"]

    def name(g):
        try:
            c, ends, _ = glyf[order[g]].getCoordinates(glyf)
        except Exception:
            return None
        return hashlib.md5(repr((list(c), list(ends))).encode()).hexdigest()[:12] if len(c) else None
    return name


def open_named(path):
    """the document with a separate name for every font object (two fonts called "Arial" number their glyphs differently),
    and {font name: outlines} for the embedded ones"""
    doc = pymupdf.open(path)
    fonts, seen = {}, set()
    for p in doc:
        for x, ext, typ, name, *_ in p.get_fonts(full=True):
            if x in seen:
                continue
            seen.add(x)
            if ext != "ttf":
                continue
            new = "/" + re.sub(r"[^A-Za-z0-9+,\-]", "", name) + f"-x{x}"
            holder = x
            t, v = doc.xref_get_key(x, "DescendantFonts")
            if t == "xref":
                v = doc.xref_object(int(v.split()[0]))
            r = re.search(r"(\d+) 0 R", v or "") if t in ("xref", "array") else None
            try:
                o = outlines(doc.extract_font(x)[3] or b"")
                doc.xref_set_key(x, "BaseFont", new)
                if r:
                    holder = int(r[1]); doc.xref_set_key(holder, "BaseFont", new)
                t, v = doc.xref_get_key(holder, "FontDescriptor")
                if t == "xref":
                    doc.xref_set_key(int(v.split()[0]), "FontName", new)
            except Exception:
                continue
            if o:
                fonts[new[1:]] = o
    return pymupdf.open("pdf", doc.tobytes()), fonts


def displaced(pairs):
    """pairs: (glyph id, stored character, drawn character) of one font. In some files of 2018-2021 the table is right and the font
    itself is damaged: every drawing sits one place away, so even the page shows "4.41.1/07" for case 5/52/2018. There the stored
    digits run in perfect order and not one of them agrees with its drawing; a wrong table is never that regular."""
    dig = {(g, o, c) for g, o, c in pairs if o.isdigit()}
    return len({o for _, o, _ in dig}) >= 5 and len({g - int(o) for g, o, _ in dig}) == 1 and all(c and c != o for _, o, c in dig)


def fixes(path, sure=None):
    """one dictionary per page: origin of the glyph -> (stored character, printed character), where one of the two is a digit and they
    differ. In fonts whose name matches `sure` every recognised digit and sign is listed, because nothing stored there can be trusted."""
    doc, fonts = open_named(path)
    glyphs, memo, pairs = [], {}, {}
    for page in doc:
        glyphs.append([])
        for sp in page.get_texttrace():
            fn, o = sp["font"], fonts.get(sp["font"])
            if not o:
                continue
            every = sure is not None and bool(sure.search(re.sub(r"-x\d+$", "", fn)))
            for code, gid, at, _ in sp["chars"]:
                if (fn, gid) not in memo:
                    memo[fn, gid] = LIB.get(o(gid) or "")
                old, c = chr(code), memo[fn, gid]
                pairs.setdefault(fn, set()).add((gid, old, c))
                if c and (every or c != old and (c.isdigit() or old.isdigit())):
                    glyphs[-1].append((fn, round(at[0], 1), round(at[1], 1), old, c))
    skip = {fn for fn, p in pairs.items() if displaced(p)}
    return [{(x, y): (old, c) for fn, x, y, old, c in pg if fn not in skip} for pg in glyphs]


def votes(path):
    """{(outline, stored character)} of one file"""
    try:
        doc, fonts = open_named(path)
    except Exception:
        return set()
    return {(fonts[sp["font"]](ch[1]), chr(ch[0])) for p in doc for sp in p.get_texttrace() if sp["font"] in fonts for ch in sp["chars"]}


def main():
    import glob
    from collections import Counter, defaultdict
    from concurrent.futures import ProcessPoolExecutor
    n = defaultdict(Counter)
    files = [f for k in ("verdicts", "appeals") for f in glob.glob(os.path.join(ROOT, "raw", k, "*.pdf"))]
    with ProcessPoolExecutor(8) as ex:
        for r in ex.map(votes, files, chunksize=8):
            for h, c in r:
                n[h][c] += 1
    lib = {h: BY_EYE.get(h, v.most_common(1)[0][0]) for h, v in n.items() if h and any(c.isdigit() for c in v)}
    lib = {h: c for h, c in lib.items() if c in SIGNS}
    for h in sorted(set(lib) - set(LIB)):
        print("new outline, check by eye:", h, lib[h], dict(n[h]))
    json.dump(dict(sorted(lib.items(), key=lambda t: (t[1], t[0]))), open(LIB_PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("outlines", len(lib))


if __name__ == "__main__":
    main()
