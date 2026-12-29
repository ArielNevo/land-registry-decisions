"""Clean text + structured fields for every verdict of the supervisors and every appeal (s.121).

Input : data/sources/{verdicts,appeals}.json (gov.il listings), raw/{verdicts,appeals}/*.pdf, data/files.json
Output: data/decisions.jsonl, data/quality.json
Run   : .venv/bin/python scripts/02_extract.py

Where each field comes from:
  office, decider, parties, city, block/plot, type, date   the gov.il listing
  summary      the official summary in the listing; where there is none, the opening paragraph (labelled so)
  outcome      rules over the closing paragraphs; data/manual_review.json holds a language model's reading of the
               documents the rules left undecided (labelled so on the site)
  parties      older records have none in the listing: read from the heading of the document where it is clear
"""
import hashlib
import importlib.util
import json
import os
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cleantext  # noqa: E402

ROOT = os.path.dirname(HERE)
_s = importlib.util.spec_from_file_location("dl", os.path.join(HERE, "01_download.py"))
dl = importlib.util.module_from_spec(_s); _s.loader.exec_module(dl)

BLOB = dl.BLOB
DECIDERS = {"דגנית קציר ברין": "דגנית קציר-ברין", "שולי אבני שוהם": "שולי אבני-שוהם", "שול אבני שוהם": "שולי אבני-שוהם", "שולי אבני": "שולי אבני-שוהם"}


def load(k):
    return json.load(open(os.path.join(ROOT, "data", "sources", k + ".json"), encoding="utf-8"))


def israel_date(iso):
    if not iso:
        return None
    if iso.endswith("Z"):                # gov.il stores local midnight as UTC (21:00/22:00 the previous day)
        return (datetime.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc) + timedelta(hours=3)).date().isoformat()
    return iso[:10]                      # already local time


def tidy(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>|&nbsp;", " ", str(s or ""))).replace('";', '"').strip(" ,;")


# ---------------------------------------------------------------- outcome
CLAIM = r"(?:ה?תביע(?:ה|ות|ת \S+)|ה?תובענ(?:ה|ות)|ה?בקש(?:ה|ות|ת \S+)|ה?ערר(?:ים)?|ה?ערעור)"
PAT = {
    "partial": rf"(?:{CLAIM}[^.\n]{{0,60}}(?:מתקבל(?:ת|ות)?|התקבל(?:ה|ו)?|להתקבל)[^.\n]{{0,25}}(?:ב?חלקה|ב?חלקן|ב?חלקו|חלקי(?:ת|ות)?|באופן חלקי))|(?:לקבל|מקבל(?:ת)?|קבלת)[^.\n]{{0,50}}(?:בחלקה|בחלקן|בחלקו|חלקית|באופן חלקי|חלקה של|חלק מ)|קבלה חלקית|(?:יתר|שאר) (?:ה?סעדים|ה?עתירות|רכיבי התביעה|חלקי התביעה|טענות)[^.\n]{{0,40}}נדח|דין התביעה[^.\n]{{0,30}}להתקבל (?:ב?חלק|באופן חלקי)",
    "accepted": rf"דין {CLAIM}[^.\n]{{0,50}}להתקבל|{CLAIM}[^.\n]{{0,40}}(?<!לא )(?<!אינה )(?:מתקבל(?:ת|ות)?|התקבל(?:ה|ו)?)(?![א-ת])|(?:אני|הנני|הריני|החלטתי|ראיתי|מצאתי|יש|סוף דבר,?)[^.\n]{{0,30}}(?:לקבל|מקבל(?:ת)?) (?:את )?{CLAIM}|(?:^|\s)קבלת ה(?:תביעה|תובענה|בקשה|ערר)|נעתר(?:ת)? ל(?:בקשה|תביעה)|מאשר(?:ת)? (?:בזאת )?(?:את )?ביצוע|להיעתר ל(?:בקשה|תביעה)|מקבל(?:ת)? (?:בזאת )?את {CLAIM}|משהתקבלה התביעה|משנתקבלה התביעה|(?:התקבלה|מתקבלת) (?:אפוא |איפוא |לפיכך |בזאת )?ה(?:תביעה|תובענה|בקשה)(?! שכנגד)|(?<!לא )מקבל(?:ת)? (?:אפוא|איפוא|לפיכך|אם כן|על כן|בזה),? את {CLAIM}",
    "rejected": rf"דין {CLAIM}[^.\n]{{0,60}}(?:להידחות|להדחות|דחייה|דחיה)|{CLAIM}[^.\n]{{0,45}}(?:נדח(?:ית|ות|תה|ו|ה|ים)|תידחה|יידחה|ידחה|נידחת)(?![א-ת])|(?:אני|הנני|הריני|החלטתי|ראיתי|מצאתי|יש|להורות על)[^.\n]{{0,30}}(?:לדחות|דוחה|דחיית) (?:את )?{CLAIM}|דוחה (?:(?:בזאת|אפוא|איפוא|לפיכך|אם כן|על כן|בזה),? )?את {CLAIM}|(?:נדחית|נדחתה) (?:אפוא |איפוא |לפיכך |בזאת )?ה(?:תביעה|תובענה|בקשה)(?! שכנגד)|דחיית ה(?:תביעה|תובענה|בקשה|ערר)|משנדחתה (?:התביעה|הבקשה)|(?:מצאתי|החלטתי|ראיתי|יש) (?:ש)?לא לקבל את {CLAIM}|אין בידי לקבל את {CLAIM}|לא מצאתי (?:מקום|עילה|הצדקה|לנכון)[^.\n]{{0,25}}(?:לקבל|להיעתר|להתערב)",
    "struck": rf"(?:מורה|מורים|להורות|ראיתי|החלטתי|יש)[^.\n]{{0,30}}(?:על )?(?:מחיקת|סילוק|למחוק|לסלק) ?(?:את )?{CLAIM}|{CLAIM}[^.\n]{{0,40}}(?:נמחק(?:ת|ים|ות)?|תימחק|יימחק|מסולק(?:ת)?|להימחק|להסתלק)(?![א-ת])|(?:לסלק|סילוק)[^.\n]{{0,25}}על הסף|מחיקת ה(?:תביעה|תובענה|הליך)|(?:היעדר|העדר|נעדר(?:ת)?|חוסר) (?:ה)?סמכות|(?:להעביר את|(?:ל?הורות(?: על)?|מורה(?: על)?) ה?עברת) (?:הדיון|התובענה|התביעה|ההליך)[^.\n]{{0,40}}ל(?:בית|בורר)",
    "consent": r"(?:ניתן|נותנ(?:ת)?|ליתן|תוקף|מאשר(?:ת)?)[^.\n]{0,40}(?:תוקף של פסק[- ]דין|תוקף)[^.\n]{0,40}(?:להסכ|הסכ)|הסכם (?:ה)?פשרה[^.\n]{0,60}תוקף|פסק[- ]דין (?:ב|מ)הסכמ|בהסכמת הצדדים[^.\n]{0,40}פסק",
}
PAT = {k: re.compile(v, re.M) for k, v in PAT.items()}
OUT = {"partial": "התקבלה בחלקה", "accepted": "התקבלה", "rejected": "נדחתה", "struck": "נמחקה או סולקה", "consent": "הסכמה או פשרה"}
CLOSING = re.compile(r"(?:^|\n)\s*(?:\d{1,3}\s*[.)]\s*)?(?:סוף דבר|סיכומו של דבר|לסיכום|סיכום|סיכום ומסקנות|התוצאה|תוצאה|אחרית דבר|לאור כל האמור|לאור האמור|אשר על כן|על כן|לפיכך|מכל האמור|מהטעמים|נוכח כל האמור|נוכח האמור)")


# a request inside the proceedings, which does not decide the claim itself
INTERIM = re.compile(
    r"(?:בקשה|בקשת|בקשות|בקשתו|בקשתה|בקשתם|בקשתן)(?: [א-ת\"'.]+){0,6} "
    r"(?:ל?תיקון (?:כתב|חוות)|לתקן (?:את )?(?:כתב|חוות)|ל?זימון|לזמן עד|ל?גילוי|ל?עיון במסמכים|ל?פסלות|פסילת|לפסול|ל?מחיקת סעיפ|ל?הוצאת|"
    r"ל?סילוק[^.\n]{0,25}על הסף|לסלק[^.\n]{0,25}על הסף|למחיקה על הסף|לדחייה על הסף|ל?עיון חוזר|ל?הארכת מועד|ל?ביטול פסק|לצרף|ל?צירוף|"
    r"ל?צו מניעה זמני|ל?סעד זמני|ל?סעדים זמניים|ל?מתן צו זמני|ל?עיכוב|ל?הפקדת ערובה|ל?ערובה|ל?הגשת ראי|להגיש ראי|להגשת תצהיר|"
    r"למינוי מומחה|להבהרה|ל?איחוד|ל?פיצול|ל?דחיית מועד|ל?הפניית שאלות)")
COUNTER = re.compile(rf"{CLAIM} ?(?:ש?כנגד|הנגדית)")
EXCEPT = re.compile(r"(?:פרט ל|מלבד|למעט|להוציא|במרבית|מרבית ה|בעיקרה|ברובה|רוב רכיבי|חלק מה?סעדים|חלק מה?עתירות)")
IN_LIMINE = re.compile(rf"(?:{CLAIM}|לדחות|דחיית|דוחה|נדחית|להידחות)[^.\n]{{0,40}}על הסף|(?:היעדר|העדר|חוסר) סמכות")


def outcome(text, kind=None):
    """the operative words first, then what changes their meaning: a counterclaim, an interim request, a dismissal in limine, an exception"""
    o, src = _outcome(COUNTER.sub("ההליך הנגדי", text))
    if src == "no text":
        return o, src
    interim = bool(INTERIM.search(text[:900]))
    if interim and kind not in ("פסק דין", "ערר") and o in ("נדחתה", "התקבלה", "התקבלה בחלקה"):
        return "החלטת ביניים", "rule"
    if o == "נדחתה":
        tail = text[-2600:]
        if not interim and kind != "ערר" and IN_LIMINE.search(tail):
            return OUT["struck"], src
        if any(EXCEPT.search(tail[max(0, m.start() - 40):m.end() + 70]) for m in PAT["rejected"].finditer(tail)):
            return OUT["partial"], src
    return o, src


def _outcome(text):
    """(label, source). The operative part = from the last closing formula within the final 40%, else the last 1,800 characters."""
    if len(text) < 80:
        return "לא זוהה", "no text"
    tail_from = max(0, len(text) - 2600)
    marks = [m.start() for m in CLOSING.finditer(text) if m.start() >= min(tail_from, int(len(text) * .6))]
    zone = text[marks[-1]:] if marks and len(text) - marks[-1] > 120 else text[tail_from + 800:]
    for z, src in ((zone, "rule"), (text[tail_from:], "rule")):
        hit = {k: [m.start() for m in p.finditer(z)] for k, p in PAT.items()}
        if hit["partial"] or (hit["accepted"] and hit["rejected"]):
            if hit["partial"]:
                return OUT["partial"], src
            # both words: undecided unless one side is a side issue; left for a full reading
            return "לא זוהה", "conflict"
        for k in ("accepted", "rejected"):
            if hit[k] and not (k == "rejected" and hit["struck"] and min(hit["struck"]) < min(hit[k])):
                return OUT[k], src
        if hit["consent"]:
            return OUT["consent"], src
        if hit["struck"]:                                           # often one head of the claim or a quoted ruling: left for a full reading
            return "לא זוהה", "struck?"
    return "לא זוהה", "none"


# ---------------------------------------------------------------- text parts
TITLE_LINE = re.compile(r"^\s*(?:פסק[- ]?דין|החלטה|גזר|פסק בוררות)(?: (?:חלקי(?:ת)?|סופי|משלים|נוסף|מתוקן|בבקשה.{0,40}|בעניין.{0,40}|משלימה|בהסכמה|בהעדר הגנה|בהיעדר הגנה|מתוקנת))?\s*[:.]?\s*$", re.M)
SPACED = re.compile(r"^\s*(?:פ\s*ס\s*ק\s+ד\s*י\s*ן|ה\s+ח\s+ל\s+ט\s+ה)\s*$", re.M)


def split_body(text):
    for rx in (TITLE_LINE, SPACED):
        for m in rx.finditer(text[:max(6000, len(text) // 3)]):
            if len(text) - m.end() > 150:
                return text[:m.start()].strip(), text[m.end():].strip()
    m = re.search(r"\n\s*(?:1\s*[.)]|א\s*[.)])\s*\S", text[:5000])
    if m:
        return text[:m.start()].strip(), text[m.start():].strip()
    return "", text.strip()


SIDE_A = r"(?:ה?תובע(?:ת|ים|ות)?|ה?מבקש(?:ת|ים|ות)?|ה?עורר(?:ת|ים|ות)?|בעניין|התובעים/המבקשים)"
SIDE_B = r"(?:ה?נתבע(?:ת|ים|ות)?|ה?משיב(?:ה|ים|ות)?)"


def party_name(chunk):
    """first party named in a heading block, or None when the block is not clearly a name"""
    c = re.sub(r"\((?:ה)?(?:תובע|נתבע|מבקש|משיב)[^)]*\)", " ", chunk)
    c = re.sub(rf"^\s*(?:{SIDE_A}|{SIDE_B})\s*(?:מס['׳.]?)?\s*[:\-–]*", "", c.strip())
    c = re.sub(r"^\s*[\-–.:]*\s*(?:1\s*[.)]?|א\s*[.)])\s*", "", c)
    first = re.split(r"\n|\s2\s*[.)]|\s\d\s*[.)]\s|ת\.?ז|ע[\"״]?י |באמצעות|ב[\"״]כ|מרח|רח[' ]|\(|;|,", c)[0].strip(" .,:-–\"'")
    words = first.split()
    if not (2 <= len(words) <= 9) or re.search(r"\d{3}|הוסר|פסק|החלטה|מפקח|לפני|בפני|תיק|נגד", first):
        return None
    return first


def parties_from_head(head):
    h = re.split(r"\n\s*[-–—\s]*נ\s?ג\s?ד\s*[-–—:\s]*\n|\s[-–]\s?נגד\s?[-–]\s", "\n" + head + "\n", maxsplit=1)
    if len(h) != 2:
        return None, None
    a, b = h
    m = [x for x in re.finditer(rf"(?:^|\n)\s*{SIDE_A}\s*(?:\([^)]*\))?\s*[:\-–]", a)]
    a = a[m[-1].start():] if m else "\n".join(a.split("\n")[-4:])
    pa = party_name(a.strip())
    pb = party_name(b.strip())
    multi = lambda t: bool(re.search(r"(?:^|\n|\s)2\s*[.)]?\s+\S", t)) or "ואח" in t
    return (pa + (" ואח'" if multi(a) else "")) if pa else None, (pb + (" ואח'" if multi(b) else "")) if pb else None


def side_title(s):
    """listing field "a; b; c" → "a ואח'" """
    names = [x.strip() for x in re.split(r"\s*;\s*", tidy(s)) if x.strip()]
    if not names:
        return None
    return names[0] + (" ואח'" if len(names) > 1 else "")


def summary_from(body):
    for p in body.split("\n"):
        p = re.sub(r"^\s*(?:\d{1,3}|[א-ת])\s*[.)]\s*", "", p).strip()
        p = re.sub(r"(?<=[.:;)\"])\s+\d{1,3}$", "", p)            # the number of the next paragraph, or of the page
        if len(p) >= 90:
            return (p[:520].rsplit(" ", 1)[0] + "…") if len(p) > 520 else p
    return ""


def read_pdf(job):
    vid, path, vocab = (*job, None)[:3]
    try:
        t, head, info = cleantext.pdf_clean(path, vocab)
        ocr = os.path.join(ROOT, "raw", "ocr", vid + ".txt")        # image-only files: text recognised by 01d_ocr.mjs
        if info.get("scanned") and os.path.exists(ocr):
            t, head, info = cleantext.ocr_clean(ocr)
    except Exception as e:                                          # a damaged file is reported, not hidden
        return vid, "", "", {"error": str(e)[:100]}
    return vid, t, head, info


MONTHS = {"ינואר": 1, "פברואר": 2, "מרץ": 3, "מרס": 3, "אפריל": 4, "מאי": 5, "יוני": 6, "יולי": 7, "אוגוסט": 8, "ספטמבר": 9, "אוקטובר": 10, "נובמבר": 11, "דצמבר": 12}
SIGNED = re.compile(r"(\d{1,2})\s*-?ב?(" + "|".join(MONTHS) + r"),?\s*(\d{4})(?!\d)|(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)")


def clean_side(p):
    """a party read from the heading, without the list number, the word "בענין:" and glued house numbers"""
    if not p:
        return p
    m = None if re.match(r"\d+ אחרים", p) else re.match(r"^\W*(\d{1,2})?\s*[./)]*\s*(?:בענין\s*:)?\s*(?=[א-ת\"X])", p)
    n, q = (int(m[1] or 0), p[m.end():]) if m else (0, p)
    q = re.sub(r"(?<=[א-ת]{3})(?=\d)|(?<=\d)(?=[א-ת]{2})", " ", q)
    q = re.sub(r"\s+(?:ב|ו-?\s*//\s*אח)(?=\s+ואח|$)", "", q)
    q = re.sub(r"\)([^()]{1,12})\(", r"(\1)", q).strip(" ./")
    return q + (" ואח'" if n >= 2 and "ואח" not in q else "")


def signed_on(body):
    """the date written at the end of a ruling ("ניתן היום, ... 21 אוגוסט 2019"), or None"""
    tail = body[-900:]
    at = [m.end() for m in re.finditer(r"ניתנה|ניתן|(?<![א-ת])היום\s*:", tail)]
    m = SIGNED.search(tail[at[-1]:at[-1] + 95]) if at else None
    if not m:
        return None
    try:
        y = int(m[3] or m[6])
        d = date(y + 2000 if y < 100 else y, MONTHS[m[2]] if m[2] else int(m[5]), int(m[1] or m[4]))
    except ValueError:
        return None
    return d if 1999 < d.year < 2027 else None


def main():
    files = json.load(open(os.path.join(ROOT, "data", "files.json"), encoding="utf-8")) if os.path.exists(os.path.join(ROOT, "data", "files.json")) else {}
    mpath = os.path.join(ROOT, "data", "manual_review.json")
    manual = json.load(open(mpath, encoding="utf-8")) if os.path.exists(mpath) else {}
    V, A = load("verdicts"), load("appeals")
    vids = dl.verdict_ids(V)
    jobs = [(v, os.path.join(ROOT, "raw", "verdicts", v + ".pdf")) for v in vids]
    aid = lambda r: "a-" + re.sub(r"[^0-9A-Za-z_]+", "-", r["UrlName"])
    jobs += [(aid(r), os.path.join(ROOT, "raw", "appeals", aid(r) + ".pdf")) for r in A if r["Data"].get("file")]
    missing = [j[0] for j in jobs if not os.path.exists(j[1])]
    jobs = [j for j in jobs if os.path.exists(j[1])]
    with ProcessPoolExecutor(8) as ex:
        T = {v: (t, h, i) for v, t, h, i in ex.map(read_pdf, jobs, chunksize=8)}
    broken = {v for v, (_, _, i) in T.items() if i.get("unmapped")}
    count = Counter(w for v, (t, _, _) in T.items() if v not in broken for w in set(cleantext.pdftext.words_of(t)))
    vocab = {w for w, n in count.items() if n >= 3}
    with ProcessPoolExecutor(6) as ex:
        T.update({v: (t, h, i) for v, t, h, i in ex.map(read_pdf, [(*j, vocab) for j in jobs if j[0] in broken], chunksize=4)})
    print("files whose final letters were restored", len(broken), "vocabulary", len(vocab))
    print("files read", len(T), "missing", len(missing), missing[:5])

    rows = []
    for vid, r in zip(vids, V):
        d = r["Data"]
        text, raw_head, info = T.get(vid, ("", "", {}))
        head, body = split_body(text)
        official = tidy((d.get("DocSummary") or {}).get("DescriptionHtmlString"))
        pa, pb, psrc = side_title(d.get("Prosecuters")), side_title(d.get("Defendants")), "gov.il"
        if not (pa and pb):
            pa, pb = parties_from_head(head)
            psrc = "document heading" if pa and pb else None
        pa, pb = clean_side(pa), clean_side(pb)
        num = re.sub(r"\s", "", str(d["FolderNum"]))
        office = tidy(d.get("Office"))
        title = f"{pa} נ' {pb}" if pa and pb else f"תיק {num} · לשכת {office}"
        pdf = next(x for x in d["Document"] if x["Extension"] == "pdf")
        dec = tidy(d.get("Supervisor"))
        kind = {"פסק דין": "פסק דין", "החלטה": "החלטה"}.get(d.get("PsakDinType"))
        ksrc = "gov.il" if kind else None
        if not kind:
            m = TITLE_LINE.search(text[:6000]) or SPACED.search(text[:6000])
            if m:
                kind, ksrc = ("החלטה" if "חלטה" in m.group(0).replace(" ", "") else "פסק דין"), "document heading"
        o, osrc = outcome(body, kind)
        rows.append({
            "id": vid, "source": "verdicts", "source_label": "פסק דין של מפקח", "title": title, "parties_source": psrc,
            "parties": [tidy(d.get("Prosecuters")), tidy(d.get("Defendants"))] if d.get("Prosecuters") else [pa or "", pb or ""],
            "lawyers": tidy(d.get("Representatives")), "date": israel_date(d.get("PsakDinDate")), "case_no": num, "office": office,
            "decider": DECIDERS.get(dec, dec), "kind": kind, "kind_source": ksrc, "city": tidy(d.get("Municipality")),
            "block": d.get("Block") or None, "plot": d.get("Plot") or None,
            "street": tidy(f"{d.get('Street') or ''} {d.get('House') or ''}"),
            "official_summary": official, "outcome": o, "outcome_source": osrc, "head": head, "body": body,
            "url": pdf["FileName"], "pages": info.get("pages"), "info": info, "sha": files.get(vid, {}).get("sha"), "size": files.get(vid, {}).get("size"),
        })
    empty_listing = 0
    for r in A:
        d = r["Data"]
        if not d:
            empty_listing += 1                                     # a blank row on the gov.il page
            continue
        text, raw_head, info = T.get(aid(r), ("", "", {}))
        head, body = split_body(text)
        num = re.search(r"(\d{1,4})\s*-\s*(\d{4})", d.get("number") or "") or re.search(r"(\d{1,4})-(\d{4})", r["UrlName"])
        num = f"{int(num.group(1))}-{num.group(2)}" if num else (d.get("number") or r["UrlName"])
        m = re.search(r"ע[\"״]?ו?[\"״]?ד\s+(.+)$", d.get("number") or "")
        dec = tidy(m.group(1)) if m else ""
        o, osrc = outcome(body, "ערר")
        f = (d.get("file") or [None])[0]
        rows.append({
            "id": aid(r), "source": "appeals", "source_label": "החלטה בערר", "title": tidy(d.get("sub")) or f"ערר {num}", "parties_source": None, "parties": ["", ""],
            "lawyers": "", "date": israel_date(d.get("date")), "case_no": num, "office": None, "decider": DECIDERS.get(dec, dec) or None,
            "kind": "החלטה בערר", "kind_source": "gov.il", "city": "", "block": None, "plot": None, "street": "", "official_summary": "",
            "outcome": o if f else "לא זוהה", "outcome_source": osrc if f else "no file", "head": head, "body": body,
            "url": files.get(aid(r), {}).get("url") or "https://www.gov.il/he/Departments/DynamicCollectors/land-appeals", "pages": info.get("pages"), "info": info,
            "sha": files.get(aid(r), {}).get("sha"), "size": files.get(aid(r), {}).get("size"), "has_file": bool(f),
        })

    # duplicates: byte-identical file, or the same text published under two records of the same case year
    norm = lambda t: hashlib.sha1(re.sub(r"[^א-ת0-9]", "", t).encode()).hexdigest()
    shingles = lambda t: (lambda w: {tuple(w[i:i + 4]) for i in range(len(w) - 3)})(re.findall(r"[א-ת]+", t))
    seen, close, signed_at, uniq, dups = {}, {}, {}, [], []
    for rec in rows:
        rec["has_file"] = rec.get("has_file", True)
        key = norm(rec["body"]) if len(rec["body"]) > 400 else None
        # the same ruling of the same day, published twice with a corrected comma or a changed letterhead
        near = (rec["office"], rec["case_no"], rec["date"], rec["source"])
        if key and key not in seen and rec["case_no"]:
            s = shingles(rec["body"])
            twin = next((o for o, t in close.get(near, []) if len(s & t) / max(1, len(s | t)) >= .98), None)
            # the same ruling listed twice under two dates: the date written at its end is the same, and so is the text
            end = signed_on(rec["body"])
            if not twin and end:
                twin = next((o for o, t in signed_at.get((rec["office"], rec["case_no"], rec["source"], end), []) if len(s & t) / max(1, len(s | t)) >= .9), None)
                if twin and rec["date"] and abs((date.fromisoformat(rec["date"]) - end).days) < abs((date.fromisoformat(twin["date"]) - end).days):
                    twin["date"] = rec["date"]                # gov.il's date that is nearer to the day of the ruling
            if twin:
                seen[key] = twin
            else:
                close.setdefault(near, []).append((rec, s))
                if end:
                    signed_at.setdefault((rec["office"], rec["case_no"], rec["source"], end), []).append((rec, s))
        if key and key in seen:
            keep = seen[key]
            end = signed_on(rec["body"])                        # one text under two dates: gov.il's date that is nearer to the day of the ruling
            if end and rec["date"] and keep["date"] and (keep["office"], keep["case_no"]) == (rec["office"], rec["case_no"]):
                if abs((date.fromisoformat(rec["date"]) - end).days) < abs((date.fromisoformat(keep["date"]) - end).days):
                    keep["date"] = rec["date"]
            keep.setdefault("aliases", []).append(rec["id"])
            if rec["id"] in manual:
                manual.setdefault(keep["id"], manual[rec["id"]])
            if not keep["official_summary"] and rec["official_summary"]:
                keep["official_summary"] = rec["official_summary"]
            if keep["parties_source"] != "gov.il" and rec["parties_source"] == "gov.il":
                for k in ("title", "parties", "parties_source", "lawyers", "city", "block", "plot", "street"):
                    keep[k] = rec[k]
            dups.append([keep["id"], rec["id"]])
            continue
        if key:
            seen[key] = rec
        uniq.append(rec)
    rows = uniq

    for rec in rows:
        for f, v in (manual.get(rec["id"]) or {}).items():
            if f in ("outcome", "kind"):
                rec[f], rec[f + "_source"] = v, "none" if v == "לא זוהה" else "model read"
        rec["outcome_undecided"] = rec["outcome_source"] if rec["outcome"] == "לא זוהה" else None
        s = rec["official_summary"]
        rec["summary"], rec["summary_kind"] = (s, "תקציר רשמי") if len(s) >= 12 else (summary_from(rec["body"]), "פסקת הפתיחה")
        if not rec["summary"]:
            rec["summary_kind"] = ""
        rec["year"] = int(rec["date"][:4]) if rec["date"] else None
        rec["text"] = rec["body"]
        d = signed_on(rec["body"]) if rec["date"] else None
        gap = abs((date.fromisoformat(rec["date"]) - d).days) if d else 0
        rec["signed"] = d.isoformat() if gap > 7 else None            # shown next to gov.il's date, which is sometimes the publication date
        rec["signed_gap"] = gap if d else None

    with open(os.path.join(ROOT, "data", "decisions.jsonl"), "w", encoding="utf-8") as fh:
        for rec in rows:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def cov(src):
        R = [r for r in rows if r["source"] == src]
        c = lambda f: dict(Counter(f(r) for r in R))
        return {"n": len(R), "outcome": c(lambda r: r["outcome"]), "outcome_source": c(lambda r: r["outcome_source"]), "summary": c(lambda r: r["summary_kind"] or "חסר"),
                "parties": c(lambda r: r["parties_source"] or "חסר"), "kind": c(lambda r: r["kind_source"] or "חסר"), "office": c(lambda r: "gov.il" if r["office"] else "חסר"),
                "decider": c(lambda r: "gov.il" if r["decider"] else "חסר"), "city": c(lambda r: "gov.il" if r["city"] else "חסר"), "date": c(lambda r: "gov.il" if r["date"] else "חסר"),
                "block": c(lambda r: "gov.il" if r["block"] else "חסר"), "text": c(lambda r: "זיהוי תווים" if r["info"].get("ocr") else "טקסט" if len(r["body"]) > 200 else ("סרוק" if r["info"].get("scanned") else "חסר"))}
    q = {"listed": {"verdicts": len(V), "appeals": len(A)}, "empty_listing_rows": empty_listing, "duplicates": dups, "files_missing": missing,
         "verdicts": cov("verdicts"), "appeals": cov("appeals"),
         "signed": {s: {"read": sum(r["signed_gap"] is not None for r in rows if r["source"] == s), "differs": sum(bool(r["signed"]) for r in rows if r["source"] == s),
                        "over_60": sum((r["signed_gap"] or 0) > 60 for r in rows if r["source"] == s)} for s in ("verdicts", "appeals")},
         "brackets_fixed": sum(bool(r["info"].get("brackets_fixed")) for r in rows), "margin_numbers": sum(bool(r["info"].get("margin_numbers")) for r in rows)}
    json.dump(q, open(os.path.join(ROOT, "data", "quality.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in q.items() if k not in ("duplicates", "files_missing")}, ensure_ascii=False, indent=1))
    print("duplicates", len(dups), dups[:12])
    print("chars", sum(len(r["body"]) for r in rows))


if __name__ == "__main__":
    main()
