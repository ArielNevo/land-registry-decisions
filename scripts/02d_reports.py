#!/usr/bin/env python3
"""Activity reports (PDF, Word, Excel) -> data/reports.jsonl, one searchable document each.
   Tables are written row by row, cells separated by " | ", so that a number stays next to its office."""
import json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw/reports")

def clean(c):
    if c is None: return ""
    if isinstance(c, float): c = int(c) if c == int(c) else round(c, 2)
    return re.sub(r"\s+", " ", str(c)).strip()

def rows_text(rows):
    out = []
    for r in rows:
        cells = [clean(c) for c in r]
        while cells and not cells[-1]: cells.pop()
        while cells and not cells[0]: cells.pop(0)
        cells = [c for i, c in enumerate(cells) if c or (i and cells[i - 1])]
        if cells: out.append(" | ".join(cells))
    return out

def xls(p):
    import xlrd
    b, out = xlrd.open_workbook(p), []
    for s in b.sheets():
        t = rows_text(s.row_values(i) for i in range(s.nrows))
        if t: out += ["[" + s.name + "]"] + t
    return out

def xlsx(p):
    import openpyxl
    b, out = openpyxl.load_workbook(p, data_only=True, read_only=True), []
    for s in b.worksheets:
        t = rows_text(s.iter_rows(values_only=True))
        if t: out += ["[" + s.title + "]"] + t
    return out

def word_text(p):
    """the main text of a Word 97 file through its piece table ([MS-DOC] 2.8.35): \\x07 ends every cell, a second one ends the row"""
    import io, struct
    from xlrd.compdoc import CompDoc
    cd = CompDoc(open(p, "rb").read(), logfile=io.StringIO())
    main = cd.get_named_stream("WordDocument")
    table = cd.get_named_stream("1Table" if struct.unpack_from("<H", main, 0x0A)[0] & 0x0200 else "0Table")
    ccp = struct.unpack_from("<i", main, 0x4C)[0]
    fc, lcb = struct.unpack_from("<II", main, 0x01A2)
    clx, i = table[fc:fc + lcb], 0
    while clx[i] == 1: i += 3 + struct.unpack_from("<h", clx, i + 1)[0]
    n = struct.unpack_from("<I", clx, i + 1)[0]; plc = clx[i + 5:i + 5 + n]; k = (n - 4) // 12
    cps, out = struct.unpack_from(f"<{k + 1}i", plc), []
    for j in range(k):
        f = struct.unpack_from("<I", plc, 4 * (k + 1) + 8 * j + 2)[0]; size = cps[j + 1] - cps[j]
        out.append(main[(f & 0x3FFFFFFF) // 2:][:size].decode("cp1252", "replace") if f & 0x40000000 else main[f:f + 2 * size].decode("utf-16-le", "replace"))
    return "".join(out)[:ccp]

def doc(p):
    """textutil loses the cell marks, so the cells are read from the file itself"""
    out, t = [], re.sub("\x13[^\x14\x15]*\x14?|\x15|[\x00-\x06\x08]", "", word_text(p))
    cells, parts = [], t.split("\x07")
    for i, part in enumerate(parts):
        if not part and cells:
            out += rows_text([cells]); cells = []; continue                                  # two marks in a row: the row ends
        lines = re.split("[\r\x0b\x0c]", part)
        if not cells and len(lines) > 1: out += [clean(x) for x in lines[:-1] if clean(x)]; lines = lines[-1:]
        cells.append(" ".join(lines))
    return out + rows_text([cells])

def pdf(p):
    import pymupdf as fitz
    out = []
    with fitz.open(p) as d:
        for pg in d:
            tabs = pg.find_tables().tables
            boxes = [fitz.Rect(t.bbox) for t in tabs]
            for b in sorted(pg.get_text("blocks"), key=lambda b: (b[1], -b[0])):
                if b[6] == 0 and not any(fitz.Rect(b[:4]).intersects(x) for x in boxes): out += [clean(l) for l in b[4].split("\n") if clean(l)]
            for t in tabs: out += rows_text([c or "" for c in r][::-1] for r in t.extract())
        return out, len(d)

def main():
    src = json.load(open(os.path.join(ROOT, "data/sources/reports.json"), encoding="utf-8"))
    files = {os.path.splitext(f)[0]: f for f in os.listdir(RAW)}
    out = []
    for r in src:
        D = r["Data"] if isinstance(r["Data"], dict) else json.loads(r["Data"])
        rid = "r-" + r["UrlName"]; f = files.get(rid); p = os.path.join(RAW, f); ext = f.rsplit(".", 1)[1].lower()
        pages = None
        if ext == "pdf": lines, pages = pdf(p)
        else: lines = {"xls": xls, "xlsx": xlsx, "doc": doc}[ext](p)
        year = 2002 + int(D["year"][0])
        title = clean(D["reports"].replace("\xa0", " "))
        if str(year) not in title and not re.search(r"20\d\d", title): title += f" ({year})"
        out.append({"id": rid, "title": title, "year": year, "text": "\n".join(lines), "pages": pages, "ext": ext, "size": os.path.getsize(p),
                    "url": f"https://www.gov.il/BlobFolder/dynamiccollectorresultitem/{r['UrlName']}/he/{D['file'][0]['FileName']}"})
    with open(os.path.join(ROOT, "data/reports.jsonl"), "w", encoding="utf-8") as fh:
        for r in out: fh.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(out), "reports,", sum(len(r["text"]) for r in out), "chars; shortest:", sorted((len(r["text"]), r["id"]) for r in out)[:6])

main()
