#!/usr/bin/env python3
"""Where each ruling happened: docs/data/map.json for the map view.

Only rulings of the Land Registry supervisors. Appeals are left out on purpose: gov.il says that names and
other details in them were changed to protect privacy, so a block number there may not be the real one.

A place comes from, in this order:
  p  block and parcel in gov.il's own fields
  t  one block and parcel named in the opening of the ruling, "גוש 2071 חלקה 195"
  a  the street address (the layer of "מפה לעם", https://github.com/zomer-g/topo-il, MIT)
  g  the block only: the middle of the block

Parcel outlines: the Survey of Israel's parcel layer through "גרסאות לעם" (over.org.il), fetched once, one request
at a time, and kept in raw/parcels/. The site itself never calls that service.

    python3 scripts/05e_map.py <topo-il folder> [--fetch]
"""
import json, math, re, statistics, sys, time, urllib.request, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw" / "parcels"; RAW.mkdir(parents=True, exist_ok=True)
API = "https://www.over.org.il/api/nadlan/parcel/{}/{}?geometry=true"
NUM = r"(?:\s*(?:מס['׳פר]*|מספר))?\s*:?\s*"
GH = re.compile(r"ב?גוש" + NUM + r"(\d{3,6})\s*,?\s*(?:ו?ב?חלקה|ח['׳])" + NUM + r"(\d{1,4})(?!\d)")
HG = re.compile(r"חלקה" + NUM + r"(\d{1,4})\s*,?\s*(?:ב|של\s*|ב־)?גוש" + NUM + r"(\d{3,6})(?!\d)")


def in_text(t):
    """the block and parcel that the opening names, when it names exactly one"""
    t = t[:4000]
    s = {(int(a), int(b)) for a, b in GH.findall(t)} | {(int(b), int(a)) for a, b in HG.findall(t)}
    return s.pop() if len(s) == 1 else None


def num(v):
    m = re.match(r"^\s*(\d+)", str(v or "")); return int(m.group(1)) if m and int(m.group(1)) else None


def fetch(g, h):
    f = RAW / f"{g}-{h}.json"
    if f.exists(): return json.loads(f.read_text("utf-8"))
    if "--fetch" not in sys.argv: return None
    for n in range(3):
        try:
            rq = urllib.request.Request(API.format(g, h), headers={"User-Agent": "land-registry-map pipeline"})
            d = json.load(urllib.request.urlopen(rq, timeout=60)); break
        except urllib.error.HTTPError as e:
            if e.code == 404: d = {"data": []}; break
            # the service is public and free: when it asks to slow down, wait as long as it says
            wait = int(e.headers.get("Retry-After") or 0) if e.code == 429 else 5 * (n + 1)
            print(e.code, "waiting", wait, flush=True); time.sleep(min(wait or 600, 4000) + 5)
        except Exception: time.sleep(5 * (n + 1))
    else: return None
    out = []
    for p in d.get("data", []):
        i = p["identity"]
        out.append({"g": i["gush"], "h": i["helka"], "city": (i.get("settlement") or {}).get("name"), "pt": i.get("point"), "geo": p.get("geometry")})
    f.write_text(json.dumps(out, ensure_ascii=False), "utf-8"); time.sleep(7)          # about 500 an hour
    return out


def main():
    topo = Path(sys.argv[1])
    D = [d for d in json.loads((ROOT / "docs/data/decisions.json").read_text("utf-8")) if d["src"] == "verdicts"]
    M = json.loads((ROOT / "docs/data/more.json").read_text("utf-8"))
    layer = json.loads((topo / "plugins/data/tabu-verdicts.geojson").read_text("utf-8"))["features"]
    by_doc = {f["properties"].get("doc"): f for f in layer}
    gi = {r[0]: r for r in json.loads((topo / "static/data/gush-index.json").read_text("utf-8"))["g"]}
    refs, check = {}, collections.Counter()
    for d in D:
        m = M.get(d["id"], {}); g, h = num(m.get("block")), num(m.get("plot"))
        f = ROOT / "docs/data/t" / f"{d['id']}.txt"; t = in_text(f.read_text("utf-8")) if f.exists() else None
        if g and h and t: check["same" if (g, h) == t else "same block" if g == t[0] else "other"] += 1
        refs[d["id"]] = (g, h, "p") if g and h else (*t, "t") if t else (g, None, "g") if g else None
    print("gov.il fields against the text, where both exist:", dict(check))
    pts, shapes, stat, far = {}, {}, collections.Counter(), []
    # gov.il's own fields also hold a few wrong numbers: a parcel 9 km or more from the other parcels of the same town is not believed
    at = collections.defaultdict(list)
    for d in D:
        r = refs[d["id"]]
        if r and r[2] == "p" and d.get("city"): at[d["city"]] += [(p["pt"]["lon"], p["pt"]["lat"]) for p in (fetch(r[0], r[1]) or [])[:1] if p["pt"] and p["pt"].get("lat")]
    def astray(town, x, y):
        v = at[town]
        return len(v) > 2 and math.hypot((x - statistics.median(a for a, _ in v)) * 94, (y - statistics.median(b for _, b in v)) * 111) > 9
    for n, d in enumerate(D):
        r = refs[d["id"]]; place = None
        if r and r[1]:
            ps = [p for p in (fetch(r[0], r[1]) or []) if p["pt"] and p["pt"].get("lat")]
            if n % 100 == 0: print(n, len(D), flush=True)
            if ps:
                p = ps[0]; place = (p["pt"]["lon"], p["pt"]["lat"], r[2]); k = f"{r[0]}/{r[1]}"
                if d.get("city") and p["city"] and d["city"].replace("-", " ").split()[0] not in p["city"].replace("-", " "):
                    far.append((r[2], d["id"], d["city"], p["city"], k))
                    if r[2] == "t" or astray(d["city"], *place[:2]): place = r = None; stat["dropped"] += 1        # the numbers belong to another place: do not use them
                if place and p["geo"] and k not in shapes: shapes[k] = json.loads(p["geo"]) if isinstance(p["geo"], str) else p["geo"]
        if not place:
            f = by_doc.get(d.get("url", "").split("/Tabu/")[-1])
            if f and f["properties"]["how"] == "a": place = (*f["geometry"]["coordinates"], "a")
        if not place and r and r[0] in gi:
            w, s, e, nn = [v / 1e4 for v in gi[r[0]][1:5]]
            if max(e - w, nn - s) < .06: place = ((w + e) / 2, (s + nn) / 2, "g")
        stat[place[2] if place else "none"] += 1
        if not place and not r: continue
        st = re.sub(r"\s+", " ", str(M.get(d["id"], {}).get("street") or "")).strip(" 0")
        pts[d["id"]] = [round(place[0], 5) if place else None, round(place[1], 5) if place else None, place[2] if place else "", r[0] if r else 0, (r[1] or 0) if r else 0] + ([st] if st else [])
    print(dict(stat)); print("city differs:", len(far), far[:15])
    # the town of every point, for the insights of the map: the block's town when the block is known (one spelling for all),
    # otherwise the town that the ruling names
    key = lambda t: re.sub(r"[^א-ת]", "", t or "").replace("יי", "י").replace("וו", "ו")
    loc = json.loads((topo / "static/data/gush-index.json").read_text("utf-8"))["loc"]; canon = {key(t): t for t in loc}
    towns, tw = [], {}
    for d in D:
        v = pts.get(d["id"])
        if not v or v[0] is None: continue
        t = loc[gi[v[3]][5]] if v[3] in gi and v[2] != "a" else canon.get(key(d.get("city")), d.get("city"))
        if not t:
            f = by_doc.get(d.get("url", "").split("/Tabu/")[-1]); t = f and canon.get(key(f["properties"].get("city")), f["properties"].get("city"))
        if not t: continue
        if t not in towns: towns.append(t)
        tw[d["id"]] = towns.index(t)
    print("towns", len(towns), "points with a town", len(tw))
    used = {f"{v[3]}/{v[4]}" for v in pts.values() if v[2] in ("p", "t")}
    def rnd(c): return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
    out = {"v": 1, "pts": pts, "towns": towns, "tw": tw, "shapes": {k: {"type": g["type"], "coordinates": rnd(g["coordinates"])} for k, g in shapes.items() if k in used}}
    f = ROOT / "docs/data/map.json"; f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    q = ROOT / "docs/data/quality.json"; Q = json.loads(q.read_text("utf-8")); Q["map"] = {k: stat[k] for k in ("p", "t", "a", "g", "none")}      # for the quality page
    q.write_text(json.dumps(Q, ensure_ascii=False, indent=1), "utf-8")
    print(len(pts), "of", len(D), "rulings,", len(out["shapes"]), "outlines,", f.stat().st_size // 1024, "KB")


if __name__ == "__main__": main()
