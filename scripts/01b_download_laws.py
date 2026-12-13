"""Fetch the current text of the statutes the Authority links to (Hebrew Wikisource, MediaWiki API).

Statutes are not subject to copyright (Copyright Act 2007, s.6); the Wikisource edition is CC BY-SA 4.0 and is credited on the site.
Output: raw/laws/<n>.json {title, revid, timestamp, html}
"""
import json
import os
import subprocess
import time
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "raw", "laws")
os.makedirs(OUT, exist_ok=True)
done = {}
for i, l in enumerate(json.load(open(os.path.join(ROOT, "data", "sources", "laws.json"), encoding="utf-8"))):
    if "wikisource.org" not in l["h"]:
        continue
    page = urllib.parse.unquote(l["h"].split("/wiki/")[1])
    if page in done:
        print("same page:", l["t"], "=", done[page]); continue
    done[page] = l["t"]
    q = urllib.parse.urlencode({"action": "parse", "page": page, "prop": "text|revid|displaytitle", "format": "json", "formatversion": 2, "redirects": 1})
    r = subprocess.run(["/usr/bin/curl", "-sS", "--max-time", "90", "https://he.wikisource.org/w/api.php?" + q], capture_output=True)
    d = json.loads(r.stdout)
    if "error" in d:
        print("MISSING", l["t"], d["error"]["info"]); continue
    p = d["parse"]
    json.dump({"listed": l["t"], "page": page, "url": l["h"], "title": p["title"], "revid": p["revid"], "html": p["text"]},
              open(os.path.join(OUT, f"{i:02d}.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(i, l["t"], len(p["text"]), p["revid"])
    time.sleep(1)
