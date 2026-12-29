"""Rebuild Hebrew lines from character positions.

PyMuPDF's default text order follows the PDF content stream; in these files that leaves sentence
punctuation on the wrong side (".העצימה") and inserts spaces inside words ("החלטות יו"). Here every
line is rebuilt from glyph boxes: glyphs are ordered right-to-left, spaces come only from real gaps,
and runs of digits / Latin letters are turned back to left-to-right (a minimal bidi pass)."""
import re
import statistics

import pymupdf

import digits

HEB = re.compile(r"[֐-׿]")
LTR = re.compile(r"[0-9A-Za-z]")
# punctuation that sits between digits inside a number/date and travels with the LTR run
NUM_JOIN = set("./:-,%")
GAP = 0.22
pymupdf.TOOLS.set_subset_fontnames(True)     # "WYLGCV++FrankRuehl": the double plus marks a font of substituted glyphs
MIRROR = {"(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<"}


def _line_text(chars):
    """chars: list of (x0, x1, c, size) for one visual line. Returns logical-order text."""
    chars = [c for c in chars if c[2] not in ("‏", "‎")]
    if not chars:
        return ""
    # Hebrew documents: a line runs right to left, also one that holds only numbers; only Latin text runs left to right.
    is_rtl = any(HEB.match(c[2]) for c in chars) or not any("A" <= c[2].upper() <= "Z" for c in chars)
    chars.sort(key=lambda c: -c[0] if is_rtl else c[0])
    out = []
    prev = None
    pending_space = 0.0          # width of a space glyph seen since the previous letter
    last = {}                    # simulated bold prints the same glyph two to four times, a hair apart
    for x0, x1, ch, size in chars:
        if not ch.isspace():
            if ch in last and abs(last[ch] - x0) < 0.06 * size:
                continue
            last[ch] = x0
        if ch.isspace():
            pending_space = max(pending_space, x1 - x0)
            continue
        if prev is not None:
            gap = (prev[0] - x1) if is_rtl else (x0 - prev[1])
            # a space glyph counts only if the letters around it are really apart: some PDFs place
            # space glyphs on top of the next letter, which splits words ("החלט ה")
            if (pending_space and gap > 0.35 * pending_space) or gap > GAP * size:
                out.append(" ")
            # a footnote mark is printed small and close to the word or number before it: "2022" + 1 is not "20221"
            elif (ch.isdigit() and (HEB.match(prev[3]) or prev[3].isdigit() or prev[3] == "%") or prev[3].isdigit() and HEB.match(ch)) and min(size, prev[2]) < 0.78 * max(size, prev[2]):
                out.append(" ")
            elif ch == "%" and prev[3].isdigit() and size > 1.28 * prev[2]:
                out.append(" ")
        out.append(ch)
        prev = (x0, x1, size, ch)
        pending_space = 0.0
    s = "".join(out)
    if not is_rtl:
        return s
    # In RTL reading order, LTR runs (numbers, Latin) came out reversed: flip them back.
    def flip(m):
        return m.group(0)[::-1]
    s = re.sub(r"%?[0-9A-Za-z](?:[0-9A-Za-z./:\-,%]*[0-9A-Za-z%])?", flip, s)
    return s


LEGACY_DIGITS = set("∞±≤≥¥\u00b5\u03bc∂∑∏π")   # 0-9 of the legacy font, as Mac Roman


def _legacy_char(ch):
    """Old reports (2004-2013) were typeset with a legacy Hebrew font: Windows-1255 bytes that the PDF exposes as
    Mac Roman characters ("˙Â·Èˆ‰"). Hebrew letters sit at 0xE0-0xFA, digits and ASCII punctuation at 0xA0-0xBF
    (ASCII + 0x80). Returns the decoded character, or None if ch is not part of that encoding."""
    ch = {"\u03bc": "\u00b5", "\u2126": "\u03a9"}.get(ch, ch)   # PDFs give Greek mu / ohm for Mac Roman 0xB5 / 0xBD
    try:
        b = ch.encode("mac_roman")[0]
    except (UnicodeEncodeError, IndexError):
        return None
    if ord(ch) < 0x80:
        return None
    if 0xE0 <= b <= 0xFA:
        return chr(0x05D0 + b - 0xE0)
    if 0xA0 <= b <= 0xBF:
        return chr(b - 0x80)
    return None


SUBST = re.compile(r"\+\+|\+\d$")      # "WYLGCV++FrankRuehl", "HLHHEH+David+1"


class Unmapped:
    """Some files of 2001-2011 keep the final letters (and the shekel sign, dashes, quotes) in a second font whose codes mean
    nothing: "ההליכי\\x1d". Each code gets a placeholder here, and resolve() finds the letter from the words it completes."""
    def __init__(self, spaces=False):
        self.repaired = False                                          # set by pdf_lines: the file had wrong digits
        self.ids, self.spaces = {}, spaces                             # spaces: in a few files even the final mem is stored as a space

    def mark(self, font, ch):
        return chr(0xE000 + self.ids.setdefault((font, ch), len(self.ids)))


PLACE = re.compile("[\ue000-\uf0ff]")
CANDS = "םןךףץ" + "\"'-" + "אבגדהוזחטיכלמנסעפצקרשת"


def words_of(text):
    return re.findall(r"[א-ת\ue000-\uf0ff](?:[א-ת\"'\-\ue000-\uf0ff]*[א-ת\ue000-\uf0ff])?", text)


def resolve(pages, vocab, marks):
    """replace every placeholder by the character that turns the most distinct words into known ones"""
    from collections import defaultdict
    text = "\n".join(t for pg in pages for _, _, t in pg)
    table = {}
    for _ in range(3):                                                # words with two unknowns become readable once one is known
        seen = defaultdict(set)
        for w in words_of(text):
            left = set(PLACE.findall(w))
            if len(left) == 1 and len(w) > 1: seen[left.pop()].add(w)
        new = {}
        for pc, ws in seen.items():
            score = {c: sum(w.replace(pc, c) in vocab for w in ws) for c in CANDS}
            best = max(CANDS, key=lambda c: score[c])
            if score[best] >= max(1 if best in "םןךףץ" else 2, 0.34 * len(ws)): new[pc] = best
        if not new: break
        table.update(new); text = text.translate(str.maketrans(new))
    for pc in set(PLACE.findall(text)):                               # no word decides: a mark after or before an amount, or a dash
        n_amount = len(re.findall(rf"\d\s?{pc}(?!\s?\d)", text))
        n_dash = len(re.findall(rf"\s{pc}\s|{pc}\s?\d", text))
        ch = marks.get(pc, "")
        if ch.isspace() or (ord(ch or "x") < 32 and not n_amount): table[pc] = " "; continue
        table[pc] = "₪" if n_amount > n_dash else "–" if n_dash else ch if ch.isascii() and (ch.isalnum() or ch in ".,:;()%/") else ""
    tr = str.maketrans(table)
    sp = [pc for pc, ch in marks.items() if ch.isspace() and table.get(pc) in tuple("םןךףץ")]
    if sp:                                                            # the same code is at times a real space: keep it where the word is whole without it
        rx = re.compile(rf"([א-ת]*)([{''.join(sp)}])(?=(.?))")
        def one(m):
            w, f = m.group(1), table[m.group(2)]
            return w + (" " if not w or re.match("[א-ת]", m.group(3)) or (w in vocab and w + f not in vocab) else f)
        pages = [[(y, z, rx.sub(one, t)) for y, z, t in pg] for pg in pages]
    return [[(y, z, t.translate(tr)) for y, z, t in pg] for pg in pages], table


def resolve_ascii(pages, vocab):
    """files of 2000-2002 where an ordinary sign stands for a final letter ("ירושלי+" = ירושלים): the sign is replaced only
    where it ends a Hebrew word, and only when that makes most of those words known ones"""
    text = "\n".join(t for pg in pages for _, _, t in pg)
    table = {}
    for c in "+!'=<>;&/(*#$%@^~\\":
        ws = set(re.findall(rf"(?<![א-ת])[א-ת]+(?={re.escape(c)}(?![א-ת]))", text))
        if len(ws) < 2: continue
        score = {f: sum(w + f in vocab for w in ws) for f in "םןךףץ"}
        best = max(score, key=score.get)
        if score[best] >= 2 and score[best] >= 0.5 * len(ws): table[c] = best
    for c, f in table.items():
        pages = [[(y, z, re.sub(rf"(?<=[א-ת]){re.escape(c)}(?![א-ת])", f, t)) for y, z, t in pg] for pg in pages]
    return pages, table


def page_lines(page, digit_fixes=None, unmapped=None):
    raw = page.get_text("rawdict")
    lines = []
    # fonts that carry the legacy encoding: any span in them with 3+ decodable glyphs and no real Hebrew
    legacy_fonts = set()
    for b in raw["blocks"]:
        for l in b.get("lines", []):
            for sp in l["spans"]:
                cs = [c["c"] for c in sp["chars"]]
                if sum(1 for ch in cs if _legacy_char(ch)) >= 3 and not any("\u05d0" <= ch <= "\u05ea" for ch in cs):
                    legacy_fonts.add(sp["font"])
    for b in raw["blocks"]:
        if b.get("type") != 0:
            continue
        for l in b["lines"]:
            chars = []
            for sp in l["spans"]:
                cs = [c["c"] for c in sp["chars"] if not c["c"].isspace()]
                legacy = sp["font"] in legacy_fonts or (cs and all(ch in LEGACY_DIGITS for ch in cs))
                for c in sp["chars"]:
                    x0, y0, x1, y1 = c["bbox"]
                    ch = c["c"]
                    if legacy:
                        ch = _legacy_char(ch) or ch
                        ch = {"(": ")", ")": "("}.get(ch, ch)   # that font draws brackets mirrored
                    new = None
                    if digit_fixes:                            # a font whose table gives another digit than the one printed
                        old, new = digit_fixes.get((round(c["origin"][0], 1), round(c["origin"][1], 1)), (None, None))
                        new = new if old == c["c"] else None
                        ch = new or ch
                    if unmapped is not None and not new and not HEB.match(ch) and (unmapped.spaces or ch not in " \xa0") and (SUBST.search(sp["font"]) or (ord(ch) < 32 and ch not in "\t\n\r")):
                        ch = unmapped.mark(sp["font"], ch)
                    if ord(ch) < 32:
                        ch = " "                                   # legacy fonts use control codes as word spaces
                    chars.append((x0, x1, ch, sp["size"], (y0 + y1) / 2))
            if chars:
                lines.append(chars)
    # PyMuPDF sometimes splits one visual line into several "lines": merge by baseline.
    merged = []
    for chars in sorted(lines, key=lambda cs: statistics.median(c[4] for c in cs)):
        y = statistics.median(c[4] for c in chars)
        size = statistics.median(c[3] for c in chars)
        if merged and abs(merged[-1][0] - y) < 0.35 * size:
            merged[-1][1].extend(chars)
        else:
            merged.append([y, list(chars), size])
    out = []
    for y, chars, size in merged:
        t = _line_text([(c[0], c[1], c[2], c[3]) for c in chars]).strip()
        if t:
            out.append((y, size, t))
    return out


def pdf_lines(path, unmapped=None):
    doc = pymupdf.open(path)
    fixes = digits.fixes(path, SUBST)
    if unmapped is not None:
        unmapped.repaired = any(old != c for f in fixes for old, c in f.values())
    return [page_lines(p, f, unmapped) for p, f in zip(doc, fixes)], doc.page_count
