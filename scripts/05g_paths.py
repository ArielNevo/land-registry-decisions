#!/usr/bin/env python3
"""The paths by situation ("יש לי נזילה", "ירשתי דירה"): data/paths.json → docs/data/paths.json.

Every quotation must stand word for word in the text the site shows, every law section and prepared question must exist,
and the numbers are counted from the site's own data. Anything that does not hold stops the build.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/data"
load = lambda p: json.loads((OUT / p).read_text(encoding="utf-8"))


def main():
    D = {d["id"]: d for d in load("decisions.json")}
    asked = {x["q"] for x in load("proc.json")["qa"]}
    issues = {i for d in D.values() for i in d.get("issues", [])}
    bad, out = [], []
    for p in json.loads((ROOT / "data/paths.json").read_text(encoding="utf-8")):
        w = p["id"]
        for x in p["rules"] + [{"law": p.get("extraLaw", [])}]:
            bad += [f"{w}: no law section {i}" for i in x.get("law", []) if D.get(i, {}).get("src") not in ("laws", "procedures")]
        bad += [f"{w}: no prepared question: {q}" for q in p.get("qs", []) if q not in asked]
        bad += [f"{w}: no issue {i}" for i in p.get("issues", []) if i not in issues]
        for s in p["said"]:
            d, f = D.get(s["d"]), OUT / f"t/{s['d']}.txt"
            if not d or not f.exists():
                bad.append(f"{w}: no document {s['d']}")
                continue
            flat = re.sub(r"\s+", " ", f.read_text(encoding="utf-8"))
            if s["q"] not in flat:
                bad.append(f"{w}: not word for word in {s['d']}: {s['q'][:60]}")
            s.pop("cut", None)
            s.update(k=d.get("kind") if d["src"] == "verdicts" else "החלטה בערר", y=(d.get("date") or "")[:4])
        for x in p["rules"] + p["said"]:
            re.compile(x.get("when", "")), re.compile(x.get("not", ""))
        src = p.get("src", "verdicts")
        hit = [d for d in D.values() if d["src"] == src and set(d.get("issues", [])) & set(p.get("issues", []))]
        if hit:
            p["n"] = len(hit)
            c = {o: sum(d.get("outcome") == o for d in hit) for o in ("התקבלה", "התקבלה בחלקה", "נדחתה")}
            p["o"] = [[o, n] for o, n in c.items()]
        if "stat" in p:
            t = [f.read_text(encoding="utf-8") for d in hit if (f := OUT / f"t/{d['id']}.txt").exists()]
            p["stat"] = p["stat"]["t"].replace("{p}", str(round(100 * sum(bool(re.search(p["stat"]["re"], x)) for x in t) / len(t))))
        out.append(p)
    if bad:
        print("\n".join(bad))
        sys.exit(1)
    (OUT / "paths.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out)} paths, {sum(len(p['said']) for p in out)} quotations, all word for word:", ", ".join(f"{p['id']} {p.get('n', '-')}" for p in out))


if __name__ == "__main__":
    main()
