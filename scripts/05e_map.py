#!/usr/bin/env python3
"""Where each ruling happened: docs/data/map.json and docs/data/blocks.json for the map view.

Only rulings of the Land Registry supervisors. Appeals are left out on purpose: gov.il says that names and
other details in them were changed to protect privacy, so a block number there may not be the real one.

A place comes from, in this order:
  p  block and parcel in gov.il's own fields
  t  one block and parcel named in the opening of the ruling, "גוש 2071 חלקה 195"
  a  the street address of gov.il's fields, found in OpenStreetMap (Nominatim) and accepted only inside that town
  g  the block only: the middle of the block

Parcels, blocks and local authorities come from the Survey of Israel (המרכז למיפוי ישראל), through the official open
feature service of GovMap. Everything is fetched once, slowly, and kept in raw/govmap/ and raw/geocode.json (never
committed). The site itself never calls these services.

    python3 scripts/05e_map.py [--fetch]
"""
import json, math, re, statistics, subprocess, sys, time, collections, urllib.parse

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw" / "govmap"; RAW.mkdir(parents=True, exist_ok=True)
GEO = ROOT / "raw" / "geocode.json"
WFS = "https://www.govmap.gov.il/api/data/mapi/wfs"
OSM = "https://nominatim.openstreetmap.org/search"
UA = {"User-Agent": "land-registry-map pipeline"}
FETCH = "--fetch" in sys.argv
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


# ---------- web mercator (the service's own grid, in metres) to longitude and latitude ----------
R = 6378137.0
def lonlat(x, y): return (x / R * 180 / math.pi, (2 * math.atan(math.exp(y / R)) - math.pi / 2) * 180 / math.pi)


def get(url, params, wait=1.5):
    """one polite request to an open public service; a slow-down answer is obeyed.
    Through the system's curl, which checks certificates against the system's own store."""
    q = url + "?" + urllib.parse.urlencode(params)
    for n in range(4):
        r = subprocess.run(["/usr/bin/curl", "-sS", "-m", "120", "-A", UA["User-Agent"], "-D", "-", q], capture_output=True)
        head, _, body = r.stdout.partition(b"\r\n\r\n")
        while head.startswith(b"HTTP/") and b" 100 " in head.split(b"\r\n")[0]: head, _, body = body.partition(b"\r\n\r\n")
        code = int(head.split()[1]) if r.returncode == 0 and head.startswith(b"HTTP/") else 0
        if code == 200:
            try: d = json.loads(body); time.sleep(wait); return d
            except ValueError: code = -1
        m = re.search(rb"(?i)retry-after:\s*(\d+)", head)
        w = int(m.group(1)) if m and code in (429, 503) else 10 * (n + 1)
        print(code or r.stderr.decode()[:120], "waiting", w, flush=True); time.sleep(min(w, 900))
    raise SystemExit("the service did not answer: " + q[:200])


def wfs(layer, **kw):
    return get(WFS, {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layer, "outputFormat": "application/json", **kw})


# ---------- geometry ----------
def rings(geom):
    return [p[0] for p in geom["coordinates"]] if geom["type"] == "MultiPolygon" else [geom["coordinates"][0]]


def inside(x, y, ring):
    c = False
    for (x1, y1, *_), (x2, y2, *_) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c


def centre(ring):
    """the centre of mass of a ring; if that falls outside (an L-shaped parcel), the inside point nearest to it"""
    a = cx = cy = 0
    for (x1, y1, *_), (x2, y2, *_) in zip(ring, ring[1:] + ring[:1]):
        f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f
    if abs(a) < 1e-12: return tuple(statistics.mean(v) for v in zip(*[p[:2] for p in ring]))
    x, y = cx / (3 * a), cy / (3 * a)
    if inside(x, y, ring): return x, y
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]; best = None
    for i in range(1, 20):
        for j in range(1, 20):
            px, py = min(xs) + (max(xs) - min(xs)) * i / 20, min(ys) + (max(ys) - min(ys)) * j / 20
            if inside(px, py, ring) and (best is None or math.hypot(px - x, py - y) < best[0]): best = (math.hypot(px - x, py - y), px, py)
    return (best[1], best[2]) if best else (x, y)


def to_ll(geom):
    return {"type": "MultiPolygon", "coordinates": [[[[round(v, 6) for v in lonlat(*p[:2])] for p in r] for r in poly] for poly in
            (geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]])]}


# ---------- the official layers ----------
def parcels(need):
    """block/parcel → {"pt": [lon, lat], "geo": polygon in degrees}. First the registered parcels of the Survey of Israel;
    a parcel not there is looked for among its unsettled parcels (חלקות לא מוסדרות), as in parts of Jerusalem."""
    have = {}
    for layer, fname in (("parcel_all", "parcels.json"), ("layer_237294", "parcels-unsettled.json")):
        got = layer_parcels(layer, RAW / fname, {k for k in need if not have.get(k)})
        have.update({k: v for k, v in got.items() if v and not have.get(k)})
        for k in need: have.setdefault(k, None)
    return have


def layer_parcels(layer, f, need):
    have = json.loads(f.read_text("utf-8")) if f.exists() else {}
    todo = sorted({k for k in need if k not in have})
    if todo and FETCH:
        print(layer, "parcels to fetch:", len(todo), flush=True)
        for i in range(0, len(todo), 40):
            part = todo[i:i + 40]; by = collections.defaultdict(list)
            for k in part: g, h = map(int, k.split("/")); by[g].append(h)
            cql = " OR ".join(f"(blocknumber={g} AND parcelnumber IN ({','.join(map(str, hs))}))" for g, hs in by.items())
            d = wfs(layer, CQL_FILTER=cql, count=400, propertyName="blocknumber,parcelnumber,subblocknumber,shape")
            for x in d.get("features", []):
                p = x["properties"]; k = f"{p['blocknumber']}/{p['parcelnumber']}"
                if not x.get("geometry") or k in have and have[k]: continue
                ring = max(rings(x["geometry"]), key=len)
                have[k] = {"pt": [round(v, 6) for v in lonlat(*centre(ring))], "geo": to_ll(x["geometry"]), "sub": p.get("subblocknumber")}
            for k in part: have.setdefault(k, None)                           # asked and not found in this layer
            f.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
            if i % 400 == 0: print(" ", i + len(part), "of", len(todo), flush=True)
    return {k: have.get(k) for k in need}


def boxes(layer, props, fname, field):
    """every feature's properties and bounding box in degrees; the service gives the box without the shape.
    Its paging repeats and skips rows, so ask by ranges of the block number and split a range that holds more than a page."""
    f = RAW / fname
    if f.exists(): return json.loads(f.read_text("utf-8"))
    if not FETCH: raise SystemExit(f"{f} is missing: run with --fetch")
    out, todo, total = {}, [(0, 1_000_000)], wfs(layer, count=1, propertyName=field).get("numberMatched")
    while todo:
        lo, hi = todo.pop()
        d = wfs(layer, propertyName=props, count=1000, CQL_FILTER=f"{field} >= {lo} AND {field} < {hi}")
        fs = d.get("features", [])
        if d.get("numberMatched", 0) > len(fs):
            mid = (lo + hi) // 2; todo += [(lo, mid), (mid, hi)]; continue
        for x in fs:
            b = x.get("bbox"); w, s_ = lonlat(b[0], b[1]); e, n = lonlat(b[2], b[3])
            out[x["id"]] = {**x["properties"], "box": [round(w, 5), round(s_, 5), round(e, 5), round(n, 5)]}
    print(layer, len(out), "of", total, flush=True)
    if total is not None and len(out) != total: raise SystemExit(f"{layer}: {len(out)} of {total}")
    out = list(out.values()); f.write_text(json.dumps(out, ensure_ascii=False), "utf-8"); return out


def towns():
    """the local authorities with their shapes, to say in which town a point is"""
    f = RAW / "authorities.json"
    if not f.exists():
        if not FETCH: raise SystemExit(f"{f} is missing: run with --fetch")
        d = wfs("regional_authorities", propertyName="muni_heb,sug_muni,shape", srsName="EPSG:4326")
        f.write_text(json.dumps([{"name": x["properties"]["muni_heb"].strip(), "kind": x["properties"]["sug_muni"], "rings": [[p[:2] for p in r] for r in rings(x["geometry"])]}
                                 for x in d["features"] if x.get("geometry")], ensure_ascii=False), "utf-8")
    T = json.loads(f.read_text("utf-8"))
    for t in T: t["box"] = [min(p[0] for r in t["rings"] for p in r), min(p[1] for r in t["rings"] for p in r), max(p[0] for r in t["rings"] for p in r), max(p[1] for r in t["rings"] for p in r)]
    return T


def town_at(T, x, y):
    for t in T:
        b = t["box"]
        if b[0] <= x <= b[2] and b[1] <= y <= b[3] and any(inside(x, y, r) for r in t["rings"]): return t
    return None


AREA = {"city", "town", "village", "hamlet", "municipality", "suburb", "neighbourhood", "quarter", "city_district", "county", "state", "region", "country"}
key = lambda t: re.sub(r"[^א-ת]", "", t or "").replace("יי", "י").replace("וו", "ו")


# ---------- street addresses ----------
def address(street, city, T, geo, box=None):
    """a street address in OpenStreetMap, accepted only inside the named town: the house itself when its number is known there,
    otherwise the street, but only if all its pieces lie within 600 m of each other (a long street is not a place)"""
    s = re.sub(r"\s+", " ", street).strip(" ,")
    m = re.match(r"^(.*?\D)\s*(\d+)", s)
    if not m: return None
    name, no = m.group(1).strip(" ,-"), m.group(2)
    words = name.split(); town = city.split(" - ")[0].strip()                     # "תל אביב - יפו" is found as "תל אביב"
    tries = [f"{no} {name}"] + ([f"{no} {' '.join(words[1:] + words[:1])}"] if len(words) == 2 else [])      # gov.il writes "ויתקין יוסף"
    k = f"{s}|{city}"
    def ok(r, q): return [{"x": float(a["lon"]), "y": float(a["lat"]), "type": a.get("addresstype") or a.get("type"), "q": q,
                           "no": (a.get("address") or {}).get("house_number")} for a in r if (a.get("addresstype") or a.get("type")) not in AREA]
    if FETCH and k not in geo:
        geo[k] = None
        for q in tries:
            r = ok(get(OSM, {"street": q, "city": town, "countrycodes": "il", "format": "jsonv2", "addressdetails": 1, "limit": 5, "accept-language": "he"}, wait=1.2), q)
            if r: geo[k] = r; break
        if not geo[k]:                                     # last: the same words as free text; [] marks that this was tried too
            q = f"{name} {no}, {town}"
            geo[k] = ok(get(OSM, {"q": q, "countrycodes": "il", "format": "jsonv2", "addressdetails": 1, "limit": 5, "accept-language": "he"}, wait=1.2), q)
        GEO.write_text(json.dumps(geo, ensure_ascii=False, indent=0), "utf-8")
    here = []
    for a in geo.get(k) or []:
        t = town_at(T, a["x"], a["y"])
        if t and key(t["name"]) and (key(t["name"]) in key(city) or key(town) in key(t["name"])): here.append(a)
    # the block of the ruling, when known and in the same town, decides between pieces: only what lies within 1 km of it counts
    off = lambda a: math.hypot(max(box[0] - a["x"], 0, a["x"] - box[2]) * 94, max(box[1] - a["y"], 0, a["y"] - box[3]) * 111) if box else 0
    here = [a for a in here if off(a) < 1]
    spread = lambda v: max(math.hypot((a["x"] - b["x"]) * 94, (a["y"] - b["y"]) * 111) for a in v for b in v)
    house = [a for a in here if a.get("no") and re.match(r"^\s*" + no + r"(?!\d)", str(a["no"]))]
    if house and spread(house) < .3: return house[0]["x"], house[0]["y"], "house"
    if house: return None                                   # the same house number in two places of the town: not known which
    if here and spread(here) < .6: return statistics.mean(a["x"] for a in here), statistics.mean(a["y"] for a in here), "street"
    return None


def main():
    D = [d for d in json.loads((ROOT / "docs/data/decisions.json").read_text("utf-8")) if d["src"] == "verdicts"]
    M = json.loads((ROOT / "docs/data/more.json").read_text("utf-8"))
    refs, check = {}, collections.Counter()
    for d in D:
        m = M.get(d["id"], {}); g, h = num(m.get("block")), num(m.get("plot"))
        f = ROOT / "docs/data/t" / f"{d['id']}.txt"; t = in_text(f.read_text("utf-8")) if f.exists() else None
        if g and h and t: check["same" if (g, h) == t else "same block" if g == t[0] else "other"] += 1
        refs[d["id"]] = (g, h, "p") if g and h else (*t, "t") if t else (g, None, "g") if g else None
    print("gov.il fields against the text, where both exist:", dict(check))
    PA = parcels({f"{r[0]}/{r[1]}" for r in refs.values() if r and r[1]})
    T = towns(); BL = boxes("sub_gush_all", "gush_num,gush_suffix", "blocks.json", "gush_num") + boxes("sheet_k_new", "gush_num,blocknumber", "blocks-unsettled.json", "blocknumber")
    blk = {}
    for b in BL:                                     # a block may have several sub-blocks: one box for all of them
        g = b.get("gush_num") or b.get("blocknumber")
        if not g: continue
        x = blk.setdefault(g, list(b["box"])); x[:] = [min(x[0], b["box"][0]), min(x[1], b["box"][1]), max(x[2], b["box"][2]), max(x[3], b["box"][3])]
    geo = json.loads(GEO.read_text("utf-8")) if GEO.exists() else {}

    def town_of(x, y): t = town_at(T, x, y); return t and t["name"]

    # gov.il's own fields also hold a few wrong numbers: a parcel 9 km or more from the other parcels of the same town is not believed
    at = collections.defaultdict(list)
    for d in D:
        r = refs[d["id"]]
        if r and r[2] == "p" and d.get("city") and PA.get(f"{r[0]}/{r[1]}"): at[d["city"]].append(PA[f"{r[0]}/{r[1]}"]["pt"])
    def astray(town, x, y):
        v = at[town]
        return len(v) > 2 and math.hypot((x - statistics.median(a for a, _ in v)) * 94, (y - statistics.median(b for _, b in v)) * 111) > 9
    kinds = {t["name"]: t["kind"] for t in T}
    pts, shapes, stat, far, tw, names = {}, {}, collections.Counter(), [], {}, []
    for d in D:
        r = refs[d["id"]]; place = None
        if r and r[1] and PA.get(f"{r[0]}/{r[1]}"):
            p = PA[f"{r[0]}/{r[1]}"]; k = f"{r[0]}/{r[1]}"; place = (*p["pt"], r[2])
            mt = town_of(*p["pt"])
            # the numbers name a parcel in another town: in a regional council the ruling names the village, so only a city or local council is compared
            ck = key(d.get("city", "").split("-")[0].split()[0]) if d.get("city") else ""
            nt = [t for t in T if ck and key(t["name"]).startswith(ck)]                # the town that the ruling names
            def off(t, x, y): b = t["box"]; return math.hypot(max(b[0] - x, 0, x - b[2]) * 94, max(b[1] - y, 0, y - b[3]) * 111)
            # a city's ruling on a parcel in the regional council around it: wrong only if the parcel is 2 km or more outside that city
            near = nt and nt[0]["kind"] != "מועצה אזורית" and min(off(t, *p["pt"]) for t in nt) < 2
            if ck and mt and (kinds.get(mt) != "מועצה אזורית" or (nt and nt[0]["kind"] != "מועצה אזורית" and not near)) and ck not in key(mt):
                far.append((r[2], d["id"], d["city"], mt, k))
                if r[2] == "t" or astray(d["city"], *p["pt"]): place = r = None; stat["dropped"] += 1
            if place and k not in shapes: shapes[k] = p["geo"]
        st = re.sub(r"\s+", " ", str(M.get(d["id"], {}).get("street") or "")).strip(" 0")
        # the block, when it is known: used only if its middle lies in the town that the ruling names (a regional council cannot be checked)
        bx = blk.get(r[0]) if r else None
        if bx and d.get("city"):
            bt = town_at(T, (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2); ck = key(d["city"].split("-")[0].split()[0])
            if bt and bt["kind"] != "מועצה אזורית" and ck not in key(bt["name"]): bx = None; stat["block elsewhere"] += 1
        if not place and st and d.get("city"):
            a = address(st, d["city"], T, geo, bx)
            if a: place = (round(a[0], 6), round(a[1], 6), "a")
        if not place and bx:
            w, s, e, n = bx
            if max(e - w, n - s) < .06: place = ((w + e) / 2, (s + n) / 2, "g")
        stat[place[2] if place else "none"] += 1
        if not place and not r: continue
        pts[d["id"]] = [round(place[0], 5) if place else None, round(place[1], 5) if place else None, place[2] if place else "", r[0] if r else 0, (r[1] or 0) if r else 0] + ([st] if st else [])
        if place:
            t = town_of(place[0], place[1]) or d.get("city")
            if t:
                if t not in names: names.append(t)
                tw[d["id"]] = names.index(t)
    print(dict(stat)); stat.pop("block elsewhere", None); print("city differs:", len(far), far[:12])
    used = {f"{v[3]}/{v[4]}" for v in pts.values() if v[2] in ("p", "t")}
    def rnd(c): return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
    out = {"v": 2, "src": "המרכז למיפוי ישראל (GovMap); כתובות: OpenStreetMap", "pts": pts, "towns": names, "tw": tw,
           "shapes": {k: {"type": g["type"], "coordinates": rnd(g["coordinates"])} for k, g in shapes.items() if k in used}}
    f = ROOT / "docs/data/map.json"; f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    # the index of every block, for "go to block": its box and its town (the town of the middle of the block)
    loc, rows = [], []
    for g, (w, s, e, n) in sorted(blk.items()):
        t = town_of((w + e) / 2, (s + n) / 2) or ""
        if t not in loc: loc.append(t)
        rows.append([g, round(w * 1e4), round(s * 1e4), round(e * 1e4), round(n * 1e4), loc.index(t)])
    (ROOT / "docs/data/blocks.json").write_text(json.dumps({"v": 1, "src": "המרכז למיפוי ישראל (GovMap)", "loc": loc, "g": rows}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    q = ROOT / "docs/data/quality.json"; Q = json.loads(q.read_text("utf-8")); Q["map"] = {k: stat[k] for k in ("p", "t", "a", "g", "none")}      # for the quality page
    q.write_text(json.dumps(Q, ensure_ascii=False, indent=1), "utf-8")
    print(len(pts), "of", len(D), "rulings,", len(out["shapes"]), "outlines,", f.stat().st_size // 1024, "KB;", len(rows), "blocks,", len(names), "towns")


if __name__ == "__main__": main()
