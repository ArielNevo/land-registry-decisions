"""One segmentation for every index: the local RAG index and the browser index cut the texts at the same places.

A passage is (doc_index, start, end): offsets into docs/data/t/<id>.txt. start = -1 marks "title + summary".
Offsets count characters, and the texts hold no characters outside the BMP, so Python and JavaScript agree."""
import re

TARGET, MAXLEN = 1150, 1500


def split(text, start=0):
    out, cs, ce = [], None, None
    for m in re.finditer(r"[^\n]+", text):
        s, e = m.start(), m.end()
        if e <= start:
            continue
        s = max(s, start)
        if cs is None:
            cs, ce = s, e
        elif e - cs > TARGET:
            out.append((cs, ce))
            cs, ce = s, e
        else:
            ce = e
        while ce - cs > MAXLEN:                         # a very long paragraph: cut at a sentence end, else at a space
            window = text[cs:cs + TARGET]
            cut = max(window.rfind(". "), window.rfind("; "), window.rfind(": "))
            cut = cut + 1 if cut > TARGET * .55 else window.rfind(" ")
            cut = cut if cut > 200 else TARGET
            out.append((cs, cs + cut))
            cs = cs + cut
            while cs < ce and text[cs] == " ":
                cs += 1
    if cs is not None and ce - cs > 0:
        out.append((cs, ce))
    merged = []
    for s, e in out:                                    # a tiny tail joins the passage before it
        if merged and e - s < 160 and e - merged[-1][0] < MAXLEN + 200:
            merged[-1] = (merged[-1][0], e)
        else:
            merged.append((s, e))
    return merged


def build(rows):
    P = []
    for di, r in enumerate(rows):
        P.append((di, -1, -1))
        # short items (a procedure, a section of a law) are fully covered by one passage
        P += [(di, s, e) for s, e in split(r["text"], r.get("body_start", 0))]
    return P


def text_of(rows, p):
    di, s, e = p
    r = rows[di]
    return (r["title"] + ". " + (r.get("summary") or "")).strip() if s < 0 else re.sub(r"\s+", " ", r["text"][s:e]).strip()
