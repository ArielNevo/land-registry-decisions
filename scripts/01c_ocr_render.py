"""Scanned verdicts (no text layer): draw every page as a grey PNG for scripts/01d_ocr.mjs."""
import json, os, pymupdf
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(ROOT, ".cache/ocr/png"); os.makedirs(out, exist_ok=True)
n = 0
for l in open(os.path.join(ROOT, "data/decisions.jsonl"), encoding="utf-8"):
    d = json.loads(l); p = os.path.join(ROOT, "raw", d["source"], d["id"] + ".pdf")
    if len(d["text"]) > 200 or not os.path.exists(p): continue
    with pymupdf.open(p) as doc:
        for i, pg in enumerate(doc):
            pg.get_pixmap(dpi=220, colorspace=pymupdf.csGRAY).save(os.path.join(out, f"{d['id']}__{i:03d}.png")); n += 1
print(n, "pages")
