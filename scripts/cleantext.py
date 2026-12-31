"""Turn the PDF lines of a verdict or an appeal into clean paragraphs.

Removed: letterhead lines that repeat on every page, page numbers, the line numbers some supervisors print in the
margin, and contact details (phone, fax, e-mail, ID numbers). Names of parties are kept: gov.il publishes them.
"""
import re
import statistics
from collections import Counter

import pdftext

HEB = re.compile(r"[א-ת]")
BOILER = re.compile("|".join([
    r"^מדינת ישראל$", r"^משרד המשפטים$", r"^מפקח(?:ת)? על (?:ה)?רישום (?:ה)?מקרקעין\s*(?:מס|תיק|$)", r"^בסמכות שופט", r"^לפי סעיף 7\d לחוק המקרקעין",
    r"^\s*-?\s*(?:עמוד|עמ')?\s*-?\s*\d{1,3}\s*(?:מתוך|/|מ-)?\s*\d{0,3}\s*-?\s*$", r"^_{4,}$", r"^\W+$",
    r"^הרשות לרישום והסדר", r"^אגף רישום והסדר", r"^לשכת המפקח", r"^www\.", r"^[-\s]*\d+[-\s]*$",
]))
CONTACT_LINE = re.compile(r"(?:טל(?:פון)?['׳]?\s*[:.]|טלפקס|פקס(?:ימיליה)?['׳]?\s*[:.]?|דוא[\"״]?ל\s*[:.]|דואר אלקטרוני|נייד\s*[:.]|e-?mail)", re.I)
PHONE = re.compile(r"(?<!\d)0(?:5\d|7\d|[23489])[-\s]?\d{3}[-\s]?\d{4}(?!\d)")
EMAIL = re.compile(r"[\w.+-]+\s?@\s?[\w.-]+", re.A)
IDNUM = re.compile(r"((?:ת\s?\.?\s?ז\s?\.?|ת\.\.|(?<![A-Za-z])[XYZ](?=\s\d{7,9}(?!\d))|תעודת זהות|ת[\"״]ז|(?:ה)?מספר (?:ה)?זהות|זהות)\s*(?:מס['׳.]?|מספר)?\s*:?\s*)\d[\d\-]{6,9}")


PASSPORT = re.compile(r"(דרכון[^\d\n]{0,25}?)[A-Z]{0,2}\d[\d\-]{5,10}(?!\d)(?:[A-Z]{1,2}(?![A-Za-z]))?")
ID_LATER = re.compile(r"((?:מספר (?:ה)?זהות|תעודת (?:ה)?זהות|ת\s?\.\s?ז\s?\.?|ת\"ז)[^\d\n]{0,60})(\d{8,9})(?!\d)")     # "מספר הזהות אשר נרשם … 012345678"


def _margin_numbers(texts):
    """indices → line text without its margin number, when the page numbers its lines 1, 2, 3 …"""
    best = None
    for pat, cut in ((re.compile(r"^(.*?)\s*(?<![\d./,-])(\d{1,2})$"), 1), (re.compile(r"^(\d{1,2})(?![\d./,)-])\s+(.*)$"), 2)):
        hits, want = [], None
        for i, t in enumerate(texts):
            m = pat.match(t)
            if not m:
                continue
            n = int(m.group(2 if cut == 1 else 1))
            if want is None or n == want or (hits and want < n <= want + 2):
                if want is None and n > 12:
                    continue
                hits.append((i, m.group(cut)))
                want = n + 1
        if len(hits) >= 6 and len(hits) >= 0.5 * len(texts) and (best is None or len(hits) > len(best)):
            best = hits
    out = list(texts)
    for i, t in best or []:
        out[i] = t.strip()
    return out, bool(best)


def fix_brackets(text):
    """some files store brackets mirrored: ")להלן" → "(להלן". Decided once per document."""
    bad = len(re.findall(r"(?:^|\s)\)(?=[א-ת\"])", text, re.M)) + len(re.findall(r"(?<=[א-ת\"])\((?=[\s.,:;]|$)", text, re.M))
    good = len(re.findall(r"(?:^|\s)\((?=[א-ת\"])", text, re.M)) + len(re.findall(r"(?<=[א-ת\"])\)(?=[\s.,:;]|$)", text, re.M))
    if bad > good and bad >= 2:
        return text.translate(str.maketrans("()", ")(")), True
    return text, False


def fix_square(text):
    """"]ראו: …[" → "[ראו: …]", once per document"""
    bad, good = len(re.findall(r"\][^\[\]\n]{1,200}\[", text)), len(re.findall(r"\[[^\[\]\n]{1,200}\]", text))
    return text.translate(str.maketrans("[]", "][")) if bad > good else text


def fix_numbering(text):
    """some fonts store automatic paragraph numbers mirrored: 9, 01, 11, 21, 31 → 9, 10, 11, 12, 13"""
    nums = re.findall(r"(?m)^(\d{2})\s*[.)]", text)
    mirrored = sum(int(a[::-1]) + 1 == int(b[::-1]) for a, b in zip(nums, nums[1:]))
    straight = sum(int(a) + 1 == int(b) for a, b in zip(nums, nums[1:]))
    return re.sub(r"(?m)^(\d)(\d)(?=[^\S\n]*[.)][^\S\n]*\S)", r"\2\1", text) if mirrored > straight and mirrored >= 2 else text


def scrub(text):
    text = PASSPORT.sub(lambda m: m[1] + "[הוסר]", text)
    text = IDNUM.sub(lambda m: m.group(1) + "[הוסר]", text)
    text = ID_LATER.sub(lambda m: m[1] + "[הוסר]" if valid_id(m[2]) and not re.search("ע\"ר|ח\"פ|עמות|חברה", m[1]) else m[0], text)
    text = PHONE.sub("[הוסר]", text)
    return EMAIL.sub("[הוסר]", text)


def valid_id(n):
    """the check digit of an Israeli ID number"""
    return sum(sum(divmod(int(c) * (1 + i % 2), 10)) for i, c in enumerate(n.zfill(9))) % 10 == 0


PARTY_ID = re.compile(r"(?m)^([^\d\n]*(?:\d{1,2}\s*[.)]?\s*)?[א-ת][א-ת \"'\-]+ )(\d{8,9})(?=\s*(?:\(|\)|$))")
# "<name>, אחר 01234567": the court system's label for an identity number that is not a regular one (a passport, a short number)
PARTY_OTHER = re.compile(r"(,\s*(?:אחר|בעל דין|דרכון)\s*:?\s*)[A-Z]{0,2}\d{5,10}(?!\d)")
HEAD = 6000                                        # some headings list dozens of parties


def hide_party_ids(text):
    """"2. <name> 012345678" among the parties at the top: an ID number without the words ת.ז. beside it"""
    top, rest = text[:HEAD], text[HEAD:]
    top = PARTY_ID.sub(lambda m: m[0] if re.search("בע\"?מ|ח\"פ|חברה|חברת|עמות|מספר|מס'", m[1]) or not valid_id(m[2]) else m[1] + "[הוסר]", top)
    return PARTY_OTHER.sub(lambda m: m[1] + "[הוסר]", top) + rest


def reflow(lines):
    if not lines:
        return ""
    med = statistics.median(len(l) for l in lines)
    long = statistics.quantiles([len(l) for l in lines], n=10)[8] if len(lines) > 10 else med
    paras, cur, prev = [], "", ""
    num = re.compile(r"^(?:\d{1,3}|[א-ת]{1,2})\s*[.)]\s*\S")
    for li, l in enumerate(lines):
        nxt = lines[li + 1] if li + 1 < len(lines) else ""
        # a short unpunctuated line right before a numbered paragraph is a section heading
        heading = len(l) < 48 and not re.search(r"[.,;:]$", l) and bool(num.match(nxt)) and not num.match(l) and prev.endswith((".", ":", "?", '"'))
        new = heading or bool(re.match(r"^(?:\d{1,3}|[א-ת]{1,2})\s*[.)]\s*\S", l)) and not re.match(r"^\d{1,2}\.\d{1,2}\.\d{2,4}", l)
        # a line clearly shorter than full width ends its paragraph
        if cur and (new or len(prev) < 0.7 * long or (prev.endswith((".", ":", "?")) and len(prev) < 0.85 * long)):
            paras.append(cur)
            cur = l
        else:
            cur = (cur + " " + l).strip()
        prev = l
    paras.append(cur)
    return "\n".join(paras)


def pdf_clean(path, vocab=None):
    """vocab: known words, for files whose final letters are stored in a font without a character table (see pdftext.resolve)"""
    un = pdftext.Unmapped()
    pages, n = pdftext.pdf_lines(path, un)
    table = {}
    if un.ids and vocab:
        pages, table = pdftext.resolve(pages, vocab, {chr(0xE000 + n): ch for (_, ch), n in un.ids.items()})
        final = lambda pgs: (lambda t: len(re.findall("[םן]", t)) / max(1, len(HEB.findall(t))))("".join(t for pg in pgs for _, _, t in pg))
        if final(pages) < 0.03:                                       # here the odd signs sit in the ordinary font
            alt, alt_table = pdftext.resolve_ascii(pdftext.pdf_lines(path)[0], vocab)
            if final(alt) > final(pages): pages, table = alt, alt_table
            un2 = pdftext.Unmapped(spaces=True)
            alt, alt_table = pdftext.resolve(pdftext.pdf_lines(path, un2)[0], vocab, {chr(0xE000 + n): ch for (_, ch), n in un2.ids.items()})
            if final(alt) > 1.2 * final(pages): pages, table = alt, alt_table
    text, head, info = clean_pages([[t for _, _, t in pg] for pg in pages], n)
    text = hide_party_ids(text)
    if un.ids:
        info["unmapped"] = len(un.ids)
        info["restored"] = "".join(sorted(v for v in table.values() if v))
    return text, head, info


# gershayim that character recognition reads as a double yod, in abbreviations that have no such spelling of their own
OCR_ABBR = {"עוייד": 'עו"ד', "עויייד": 'עו"ד', "עו'יד": 'עו"ד', "בייכ": 'ב"כ', "ב'יכ": 'ב"כ', "הנייל": 'הנ"ל', "הנ'יל": 'הנ"ל', "סהייכ": 'סה"כ', "ביהמייש": 'ביהמ"ש', "בימייש": 'בימ"ש',
            "פסייד": 'פס"ד', "שכייט": 'שכ"ט', "תייא": 'ת"א', "עייי": 'ע"י', "עפייי": 'עפ"י', "חייו": 'ח"ו', "חוייד": 'חוו"ד', "חווייד": 'חוו"ד', "צייל": 'צ"ל', "דוייח": 'דו"ח', "תמייא": 'תמ"א', "מייר": 'מ"ר',
            "כייב": 'כ"ב', "עייא": 'ע"א', "רעייא": 'רע"א', "בעייה": 'בע"ה', "כבי": "כב'", "מסי": "מס'", "פסק-רין": "פסק-דין", "פסק רין": "פסק דין"}
OCR_RE = re.compile(r"(?<![א-ת])([ושהכלבמ]{0,2})(" + "|".join(map(re.escape, sorted(OCR_ABBR, key=len, reverse=True))) + r")(?![א-ת])")
PAGE_OF = re.compile(r"^עמוד \S{1,4} מתוך \S{1,4}")


def ocr_clean(path):
    """recognised text (01d_ocr.mjs), one page per form feed; lines without real words are stamps, signatures and specks"""
    raw = open(path, encoding="utf-8").read().split("\f")
    pages = []
    for pg in raw:
        out = []
        for l in pg.split("\n"):
            l = OCR_RE.sub(lambda m: m.group(1) + OCR_ABBR[m.group(2)], re.sub(r"\s+", " ", l).strip(" |=_~\\"))
            words = re.findall(r"[א-ת]{3,}", l)
            if l and not PAGE_OF.search(l) and (len(words) >= 2 or (words and len(l) < 30 and len("".join(words)) >= 0.6 * len(l.replace(" ", "")))):
                out.append(l)
        pages.append(out)
    text, head, info = clean_pages(pages, len(pages))
    return text, head, {**info, "ocr": True, "scanned": False}


GLUED = re.compile(r"(?<=[א-ת][םןץףך])(?=[א-ת]{2,})")
YY = re.compile(r"(?<![א-ת\"])יי(ה[א-ת]{3,}(?: [א-ת]+){0,4})יי(?![א-ת])")


def repair(text):
    """two losses of old fonts: a final letter in mid-word marks a lost space (ביןהיתר), and quotation marks read as יי"""
    return GLUED.sub(" ", YY.sub(r'"\1"', text))


def clean_pages(pages, n):
    raw_head = "\n".join(pages[0][:45]) if pages else ""
    raw_len = sum(len(t) for pg in pages for t in pg)
    info = {"pages": n, "margin_numbers": False}
    # lines repeated (digits ignored) on many pages = running header / footer
    key = lambda t: re.sub(r"\d+", "#", re.sub(r"\s+", "", t))
    rep = Counter(k for pg in pages for k in {key(t) for t in pg[:9] + pg[-5:]})
    limit = max(3, 0.45 * len(pages))
    lines = []
    for pi, pg in enumerate(pages):
        pg, had = _margin_numbers([re.sub(r"\s+", " ", t).strip() for t in pg])
        info["margin_numbers"] |= had
        out = []
        for i, t in enumerate(pg):
            edge = i < 9 or i >= len(pg) - 5
            if not t or BOILER.search(t) or (edge and len(pages) >= 3 and rep[key(t)] >= limit and (pi or len(t) < 40)):
                continue
            t = re.sub(r"\s*עמוד \d+(?: מתוך \d+)?\s*$", "", t)
            if i >= len(pg) - 2:
                t = re.sub(rf"\s{pi + 1}$", "", t)               # page number glued to the last line
            if CONTACT_LINE.search(t) and len(t) < 160 and (PHONE.search(re.sub(r"\s", "", t)) or "@" in t or re.search(r"\d{7,}", t)):
                continue
            if t:
                out.append(t)
        lines += out
    joined, info["brackets_fixed"] = fix_brackets("\n".join(lines))
    text = fix_numbering(reflow(fix_square(joined).split("\n")))
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-�]", "", scrub(text))
    text = re.sub(r"[ \t]{2,}", " ", text)
    heb = len(HEB.findall(text))
    info["chars"] = len(text)
    info["scanned"] = n and raw_len / n < 150
    info["hebrew_share"] = round(heb / max(1, len(re.sub(r"\s", "", text))), 2)
    if info["hebrew_share"] < 0.2 and "Adobe Reader" in text:          # a dynamic form: the file holds only a "please wait" page
        text, info["form_only"] = "", True
    text = repair(text)
    return text, raw_head, info
