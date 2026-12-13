"""Download every published file of the Land Registry portal (verdicts, appeals, activity reports, laws).

Input : data/sources/*.json (the listings, exported from the public gov.il pages)
Output: raw/<kind>/<id>.<ext>  — kept outside git; the site links to the official copy of each file
        data/files.json        — id → file, size, sha256, official URL
Uses /usr/bin/curl with its default User-Agent. Re-running skips files that already exist.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, RAW = os.path.join(ROOT, "data", "sources"), os.path.join(ROOT, "raw")
BLOB = "https://www.gov.il/BlobFolder/dynamiccollectorresultitem/%s/he/%s"


def load(k):
    return json.load(open(os.path.join(SRC, k + ".json"), encoding="utf-8"))


def verdict_ids(rows):
    """v-<office>-<number>-<year>, plus -2, -3 … when a file has several published decisions (oldest first)"""
    order = sorted(range(len(rows)), key=lambda i: (str(rows[i]["Data"]["PsakDinDate"]), rows[i]["Data"]["Document"][0]["FileName"]))
    seen, ids = Counter(), [None] * len(rows)
    for i in order:
        base = "v-" + re.sub(r"[^0-9A-Za-z]+", "-", str(rows[i]["Data"]["FolderNum"])).strip("-")
        seen[base] += 1
        ids[i] = base if seen[base] == 1 else f"{base}-{seen[base]}"
    return ids


def jobs():
    out = []
    rows = load("verdicts")
    for vid, r in zip(verdict_ids(rows), rows):
        pdf = next(d for d in r["Data"]["Document"] if d["Extension"] == "pdf")
        out.append((vid, "verdicts", "pdf", pdf["FileName"]))
    for kind in ("appeals", "reports"):
        for r in load(kind):
            for n, f in enumerate(r["Data"].get("file") or []):
                ext = (f.get("Extension") or f["FileName"].rsplit(".", 1)[-1]).lower()
                out.append((kind[0] + "-" + re.sub(r"[^0-9A-Za-z_]+", "-", r["UrlName"]) + (f"-f{n+1}" if n else ""), kind, ext,
                            BLOB % (urllib.parse.quote(r["UrlName"]), urllib.parse.quote(f["FileName"]))))
    for r in load("laws"):
        if r["h"].lower().endswith(".pdf"):
            out.append(("l-digital-procedure", "laws", "pdf", r["h"]))
    return out


def ok(path):
    return os.path.exists(path) and os.path.getsize(path) > 500


def fetch_batch(batch):
    """one curl process, one kept-alive connection, for a batch of files (the server limits new connections)"""
    for attempt in range(5):
        left = [(os.path.join(RAW, k, f"{v}.{e}"), u) for v, k, e, u in batch if not ok(os.path.join(RAW, k, f"{v}.{e}"))]
        if not left:
            break
        time.sleep(attempt * 5)
        cfg = []
        for path, url in left:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            cfg += ['url = "%s"' % url, 'output = "%s.part"' % path]
        subprocess.run(["/usr/bin/curl", "-sS", "-L", "--fail", "--globoff", "--connect-timeout", "30", "--speed-limit", "100", "--speed-time", "60", "-K", "-"],
                       input="\n".join(cfg), text=True, capture_output=True)
        for path, _ in left:
            part = path + ".part"
            if os.path.exists(part):
                head = open(part, "rb").read()
                good = len(head) > 500 and not head[:300].lstrip().lower().startswith((b"<!doctype", b"<html")) \
                    and (not path.endswith(".pdf") or b"%%EOF" in head[-2048:])
                os.replace(part, path) if good else os.remove(part)


def record(job):
    vid, kind, ext, url = job
    path = os.path.join(RAW, kind, f"{vid}.{ext}")
    if not ok(path):
        return vid, {"kind": kind, "url": url, "error": "download failed"}
    b = open(path, "rb").read()
    return vid, {"kind": kind, "url": url, "file": os.path.relpath(path, ROOT), "size": len(b), "sha": hashlib.sha256(b).hexdigest()[:16]}


def main():
    todo, files = jobs(), {}
    assert len({j[0] for j in todo}) == len(todo), "ids are not unique"
    batches = [todo[i:i + 20] for i in range(0, len(todo), 20)]
    with ThreadPoolExecutor(3) as ex:
        for n, _ in enumerate(ex.map(fetch_batch, batches), 1):
            if n % 10 == 0:
                print(n * 20, "/", len(todo), flush=True)
    files = dict(record(j) for j in todo)
    json.dump(files, open(os.path.join(ROOT, "data", "files.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(Counter((f["kind"], "ok" if "file" in f else "FAILED") for f in files.values()))
    print("MB", round(sum(f.get("size", 0) for f in files.values()) / 1e6))
    print("failed:", [k for k, f in files.items() if "file" not in f][:20])


if __name__ == "__main__":
    sys.exit(main())
