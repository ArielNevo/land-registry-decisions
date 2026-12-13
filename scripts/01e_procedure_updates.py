"""Notices and procedure directives of the Land Registry (the gov.il news collector) and the files linked from the procedures book.

Input : data/sources/news_raw.json  (page text + links of every item, read in a browser; see README)
        data/sources/procedures.json
Output: data/sources/news.json      clean records: id, title, date, updated, body, files
        data/sources/proc_links.json every outgoing link of the book and whether it still works
        raw/news/, raw/procfiles/   the files (kept outside git)
"""
import collections
import json
import os
import re
import subprocess
import time
import urllib.parse

from lxml import html as LH

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "sources")
FILE = re.compile(r"\.(pdf|docx?|xlsx?|jpg)(?:$|\?)", re.I)
TAIL = re.compile(r"\n(?:שימו לב, במקרה של סתירה|קבצים מצורפים|אולי יעניין|נושאים קשורים|מצאת טעות)[\s\S]*$")


def quote(u):
    p = urllib.parse.urlsplit(u)
    return urllib.parse.urlunsplit((p.scheme, p.netloc, urllib.parse.quote(urllib.parse.unquote(p.path)), p.query, ""))


def get(url, path=None):
    """download (or only test) a public file with curl's own User-Agent; returns the HTTP status"""
    out = subprocess.run(["/usr/bin/curl", "-sS", "-L", "--globoff", "--max-time", "90", "-o", path or "/dev/null", "-w", "%{http_code} %{content_type}", quote(url)],
                         capture_output=True, text=True)
    return out.stdout.strip() or "000"


def news():
    raw = json.load(open(os.path.join(SRC, "news_raw.json"), encoding="utf-8"))
    rows = []
    for u, v in raw.items():
        t = v["text"].replace("\xa0", " ").strip()
        title = t.split("\n")[0].strip()
        d = lambda k: (lambda m: "-".join(reversed(m.group(1).split("."))) if m else None)(re.search(k + r":\s*(\d\d\.\d\d\.\d{4})", t))
        head, _, body = t.partition("שתפו:")
        lead = "\n".join(x for x in head.split("\n")[1:] if x.strip() and not x.startswith("סוג:")).strip()
        body = TAIL.sub("", "\n" + body).strip()
        files, seen = [], set()
        for a, h in v["links"]:
            if not h or not FILE.search(h):
                continue
            h = urllib.parse.urljoin("https://www.gov.il", h).split("?")[0]
            if h.lower() in seen:
                continue
            seen.add(h.lower())
            files.append({"name": re.sub(r"\s+", " ", a).strip(), "url": h})
        rows.append({"id": "n-" + u.rsplit("/", 1)[1], "title": title, "lead": lead, "date": d("תאריך פרסום"), "updated": d("תאריך עדכון"), "body": body,
                     "url": "https://www.gov.il" + u, "files": files})
    for r in rows:
        for k, f in enumerate(r["files"]):
            ext = FILE.search(f["url"]).group(1).lower()
            f["local"] = f"raw/news/{r['id']}-{k + 1}.{ext}"
            p = os.path.join(ROOT, f["local"])
            if not os.path.exists(p) or os.path.getsize(p) < 500:
                f["status"] = get(f["url"], p)
                time.sleep(.4)
            else:
                f["status"] = f.get("status") or "200"
            f["ok"] = os.path.exists(p) and open(p, "rb").read(5)[:4] in (b"%PDF", b"PK\x03\x04", b"\xd0\xcf\x11\xe0", b"\xff\xd8\xff\xe0", b"\xff\xd8\xff\xe1")
    rows.sort(key=lambda r: r["date"] or "", reverse=True)
    json.dump(rows, open(os.path.join(SRC, "news.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("news", len(rows), "files", sum(len(r["files"]) for r in rows), "not downloaded", [(r["id"], f["name"][:40], f["status"]) for r in rows for f in r["files"] if not f["ok"]])


def links():
    src = json.load(open(os.path.join(SRC, "procedures.json"), encoding="utf-8"))
    found = collections.OrderedDict()
    for h in src["html"]:
        for a in LH.fromstring("<div>" + h + "</div>").iter("a"):
            u = (a.get("href") or "").strip()
            if not u:
                continue
            e = a
            sec = ""
            while e is not None and not sec:                     # the section the link sits in: the closest numbered <li>
                if e.tag == "li":
                    for x in e.iter("a"):
                        i = (x.get("id") or "").strip(" .")
                        if re.fullmatch(r"\d+(\.\d+)+", i):
                            sec = i
                            break
                e = e.getparent()
            found.setdefault(u, {"url": u, "text": re.sub(r"\s+", " ", a.text_content()).strip(), "in": []})["in"].append(sec)
    out = []
    for u, r in found.items():
        if u.startswith("#"):
            r["kind"] = "internal"
        elif u.startswith("http"):
            r["kind"] = "file" if FILE.search(u) else "page"
            p = os.path.join(ROOT, "raw", "procfiles", urllib.parse.unquote(u.split("?")[0].rsplit("/", 1)[1])) if r["kind"] == "file" else None
            if p and os.path.exists(p) and os.path.getsize(p) > 500 and open(p, "rb").read(2) in (b"%P", b"PK", b"\xd0\xcf"):
                r["status"] = "200"
            else:
                r["status"] = get(u, p)
                time.sleep(9)
            if p:
                r["local"] = os.path.relpath(p, ROOT)
                r["ok"] = os.path.exists(p) and open(p, "rb").read(2) in (b"%P", b"PK", b"\xd0\xcf")
        else:
            r["kind"] = "other"
        out.append(r)
    json.dump(out, open(os.path.join(SRC, "proc_links.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("links", collections.Counter(r["kind"] for r in out), "bad", [(r["url"][-70:], r.get("status"), r["in"]) for r in out if r["kind"] == "file" and not r["ok"]])
    print("pages", [(r["url"][:90], r["status"]) for r in out if r["kind"] == "page"])


if __name__ == "__main__":
    news()
    links()
