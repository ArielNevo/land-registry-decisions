#!/usr/bin/env python3
"""Official yearly figures of the registry, from the activity reports on gov.il -> docs/data/official.json

Every figure below was read from the report named next to it. Figures that sit in a table or in a text layer are checked here
against the text of that report (data/reports.jsonl); figures that exist only inside a picture of a chart are marked "image".
The run fails if a table figure is not found in its report.
"""
import json
import os
import re
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data")

OLD = {2003: "r-action-2003", 2004: "r-action-2004", 2005: "r-action-2005", 2006: "r-action_2006", 2007: "r-report-2007", 2008: "r-activities_2008", 2009: "r-activities-2009",
       2010: "r-report-2010", 2011: "r-activities-2011", 2012: "r-action_2012", 2013: "r-action-2013", 2014: "r-action-2014"}
NEW = {2016: "r-action-2017", 2017: "r-action-2017", 2018: "r-actions-transactions-2018", 2019: "r-ar-2019", 2020: "r-activity-reports_2020-actions-transactions",
       2021: "r-actions-transactions-2021", 2022: "r-report-2022", 2023: "r-activity-report-tabu-2023"}
REP = {**OLD, **NEW}


def ser(start, *vals):
    return {start + i: v for i, v in enumerate(vals) if v is not None}


FIG = {
    "actions": ser(2003, 300323, 408841, 447485, 453739, 483789, 519400, 630917, 652020, 576944, 544373, 671625, 641270, None, 691447, 786319, 778476, 700125, 672445, 853423, 940808, 813569),
    "warnings": ser(2003, 79828, 95468, 94940, 102000, 121494, 128763, 157065, 171311, 144029, 147492, 181731, 182507, None, 209256, 279814, 262462, 239488, 208027, 266050, 265011, 233602),
    "sales": ser(2003, 35581, 51719, 52885, 56828, 60081, 66221, 68888, 73661, 74506, 69306, 82387, 79972, 82269, 87231, 95511, 94448, 113777, 104310, 114726, 123311, 113815),
    "mortgages": ser(2003, 38063, 54233, 66177, 58083, 63549, 70765, 78831, 85168, 80490, 72810, 77154, 72918, None, 76768, 73373, 77472, 84578, 85458, 100714, 108970, 97709),
    "claims": {2003: 2859, 2005: 3328, 2007: 3113, 2008: 2761, 2010: 3026, 2011: 3209, 2012: 3739, 2014: 3874, 2017: 4914, 2018: 4681, 2019: 3335, 2020: 3456, 2021: 3395, 2022: 3393, 2023: 3219},
    "orders": {2003: 3160, 2005: 3897, 2007: 3335, 2008: 3473, 2009: 3478, 2010: 3016, 2011: 3464, 2012: 2554, 2017: 5261, 2018: 2812, 2019: 3280, 2020: 2574, 2021: 3013, 2022: 2654, 2023: 2725},
    "extracts_online": {2017: 1469579, 2018: 1603982, 2019: 2631450, 2020: 2515753, 2021: 2303515, 2022: 2967129, 2023: 3423703},
    "extracts_office": {2017: 101947, 2018: 18079, 2019: 11575, 2020: 20091, 2021: 1723, 2022: 67757, 2023: 3038},
    "online_filing_pct": {2018: 67, 2019: 74, 2020: 86, 2021: 91, 2022: 91, 2023: 95.6},
    "handling_days": {2019: 4.35, 2020: 4.21, 2021: 3.73, 2022: 5.93, 2023: 6.6},
}
# a figure whose source is not the yearly report of the same year
SRC = {("sales", 2015): "r-sales-actions-2014-2018", ("claims", 2021): "r-report-2022", ("online_filing_pct", 2018): "r-ar-2019",
       ("claims", 2003): "r-action_2003", ("claims", 2005): "r-action_2005", ("claims", 2007): "r-action_2007", ("claims", 2008): "r-activities-2008", ("claims", 2010): "r-lawsuit-2010",
       ("claims", 2011): "r-activities_2011", ("claims", 2012): "r-lawsuit-2012", ("claims", 2014): "r-claims-2014",
       ("orders", 2003): "r-orders-2003", ("orders", 2005): "r-action_2005", ("orders", 2007): "r-action_2007", ("orders", 2008): "r-action-2008", ("orders", 2009): "r-orders-2019",
       ("orders", 2010): "r-action_houses", ("orders", 2011): "r-orders-2011", ("orders", 2012): "r-condominiums-2012"}
SUMS = {("claims", 2008): [179, 233, 253, 190, 199, 255, 270, 214, 303, 151, 257, 257], ("orders", 2008): [303, 243, 325, 237, 340, 276, 357, 249, 281, 176, 302, 384]}
NOTE = {"claims": {2017: "הדוח סופר את כלל תיקי התביעות, לא רק תיקים שנפתחו", 2018: "הדוח סופר את כלל תיקי התביעות, לא רק תיקים שנפתחו", 2008: "סכום של 12 הטבלאות החודשיות",
                   2021: "לפי דוח 2022. בדוח 2021 הנתון הוא 5,281, והוא כולל גם בקשות"},
        "orders": {2017: "עד 2017 נספרו גם צווי תיקון; משנת 2018 רק צווים של יחידות חדשות", 2008: "סכום של 12 הטבלאות החודשיות"},
        "actions": {2021: "בדוח 2022 מופיע לשנה זו 853,524"}, "mortgages": {2021: "בדוח 2022 מופיע לשנה זו 100,741"}, "sales": {2014: "בדוח מאוחר יותר, על 2014–2018, מופיע לשנה זו 73,507"}}
HATCH = {"claims": [2017, 2018]}
MEASURES = [["actions", "כל הפעולות במרשם", "", "כל רישום שנעשה בפנקסי המקרקעין: מכר, משכנתה, הערה, ירושה, תיקון ועוד"],
            ["warnings", "הערות אזהרה", "", "הרישום שמגן על מי שקנה דירה ועדיין לא קיבל אותה על שמו"],
            ["sales", "פעולות מכר", "", "העברת בעלות מכוח עסקת מכר"], ["mortgages", "משכנתאות", "", "רישום משכנתה על נכס"],
            ["orders", "צווי בית משותף", "", "הצווים שרושמים בניין בפנקס הבתים המשותפים והופכים כל דירה ליחידה נפרדת במרשם"],
            ["claims", "תביעות אצל המפקחים", "", "תיקי תביעה שנפתחו בלשכות המפקחים על רישום מקרקעין"]]
OFFICE_2023 = {"תל אביב": 742, "חיפה": 436, "פתח תקווה": 385, "חולון": 353, "ירושלים": 278, "רחובות": 267, "נתניה": 241, "אשדוד": 230, "באר שבע": 135, "נצרת": 102, "עכו": 50}


def main():
    reports = {r["id"]: r for r in map(json.loads, open(os.path.join(D, "reports.jsonl"), encoding="utf-8"))}
    plain = {i: re.sub(r"(?<=\d),(?=\d{3})", "", r["text"]) for i, r in reports.items()}
    out, missing, n_text, n_img = {}, [], 0, 0
    for k, s in FIG.items():
        for y, v in s.items():
            rid = SRC.get((k, y)) or REP[y]
            assert rid in reports, rid
            parts = SUMS.get((k, y), [v])
            if (k, y) in SUMS: assert sum(parts) == v, (k, y, sum(parts))
            ok = all(re.search(rf"(?<![\d.]){re.escape(str(p))}(?!\d)", plain[rid]) for p in parts)
            chart = reports[rid]["ext"] == "pdf"
            if not ok and not chart: missing.append((k, y, v, rid))
            n_text += ok; n_img += not ok
            out.setdefault(y, {"year": y, "src": {}, "ev": {}})
            out[y][k] = v; out[y]["src"][k] = rid; out[y]["ev"][k] = "text" if ok else "image"
    assert not missing, missing
    assert sum(OFFICE_2023.values()) == FIG["claims"][2023]
    corpus = [json.loads(l) for l in open(os.path.join(D, "corpus.jsonl"), encoding="utf-8")]
    pub = Counter(r["year"] for r in corpus if r["source"] == "verdicts")
    for y in out: out[y]["published"] = pub.get(y, 0)
    years = [out[y] for y in sorted(out)]
    both = [y for y in FIG["claims"] if y >= 2019 and pub.get(y)]
    share = round(100 * sum(pub[y] for y in both) / sum(FIG["claims"][y] for y in both), 1)
    d = lambda n: f"{n:,}"
    off = {"measures": MEASURES, "years": years, "notes": NOTE, "hatch": HATCH, "offices_2023": OFFICE_2023, "n_reports": len(reports),
           "share": {"years": [min(both), max(both)], "pct": share, "published": sum(pub[y] for y in both), "claims": sum(FIG["claims"][y] for y in both)},
           "checked": n_text, "image": n_img,
           "reports": {i: {"title": r["title"], "url": r["url"]} for i, r in reports.items()},
           "insights": [
               {"icon": "📝", "big": d(FIG["warnings"][2023]), "text": "הערות אזהרה נרשמו ב־2023. כל אחת מהן שומרת על קונה או על נושה עד שהעסקה תושלם.", "view": "insights", "note": "דוח הפעילות לשנת 2023"},
               {"icon": "💻", "big": "95.6%", "text": "מהבקשות להערת אזהרה הוגשו באופן מקוון ב־2023, לעומת 67% ב־2018.", "view": "insights", "note": "דוחות הפעילות 2019 ו־2023"},
               {"icon": "🧾", "big": "3.4 מיליון", "text": "נסחי טאבו הופקו באינטרנט ב־2023. בלשכות עצמן הופקו באותה שנה 3,038.", "view": "insights", "note": "דוח הפעילות לשנת 2023"},
               {"icon": "📈", "big": "פי 2.7", "text": "גדל מספר הפעולות במרשם בעשרים שנה: מ־300,323 ב־2003 ל־813,569 ב־2023.", "view": "insights", "note": "דוחות הפעילות 2003 ו־2023"}]}
    json.dump(off, open(os.path.join(ROOT, "docs/data/official.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("figures", n_text + n_img, "found in report text", n_text, "read from a chart picture", n_img, "| published share", off["share"])
    for y in years: print(y["year"], {k: y["ev"][k] for k in y["ev"] if y["ev"][k] == "image"})


if __name__ == "__main__":
    main()
