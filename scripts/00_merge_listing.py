"""Add newly published records to a stored gov.il listing.

The listings open only in a browser (gov.il refuses scripted calls), so the new records are read there and saved as JSON;
this script adds the ones that are missing. Records already stored are left untouched, so their ids do not change.

Usage: python scripts/00_merge_listing.py verdicts new.json
       python scripts/00_merge_listing.py appeals  new.json
Input: a list of records as the listing returns them, {"Data": {…}} and for appeals also "UrlName".
"""
import json
import os
import re
import sys

SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "sources")
KEY = {"verdicts": lambda r: (r["Data"]["FolderNum"], r["Data"]["PsakDinDate"][:10], next(d["FileName"] for d in r["Data"]["Document"] if d["Extension"] == "pdf")),
       "appeals": lambda r: r["UrlName"]}


def clean(kind, r):
    """only addresses of gov.il and plain file names go on to the download script"""
    d = r["Data"]
    if kind == "verdicts":
        return all(re.fullmatch(r"https://([a-z0-9-]+\.)*gov\.il/[^\s\"\\\\]+", f["FileName"], re.I) and re.fullmatch(r"[A-Za-z]{3,4}", f["Extension"]) for f in d["Document"])
    return not re.search(r"[\x00-\x1f\"\\\\]", r["UrlName"]) and all(not re.search(r"[\x00-\x1f]", f["FileName"]) and re.fullmatch(r"[A-Za-z]{3,4}|", f.get("Extension") or "") for f in d.get("file") or [])


def main(kind, path):
    file = os.path.join(SRC, kind + ".json")
    have, new = json.load(open(file, encoding="utf-8")), json.load(open(path, encoding="utf-8"))
    known = {KEY[kind](r) for r in have}
    add = [r for r in new if KEY[kind](r) not in known]
    bad = [r for r in add if not clean(kind, r)]
    if bad:
        sys.exit(f"{len(bad)} records have an unexpected file address or type, nothing was added")
    text = json.dumps(have + add, ensure_ascii=False, indent=0)
    if add:
        open(file, "w", encoding="utf-8").write(text)
    print(f"{kind}: {len(have)} stored, {len(add)} added")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in KEY:
        sys.exit(__doc__)
    main(*sys.argv[1:])
