"""Single rules of the procedures, each marked with the act and the circumstances it applies to → docs/data/rules.json

Input : data/proc/rules/*.json (written by a model that read every section, reviewed by another reader; see data/proc/rules/README.md)
Output: docs/data/rules.json  {op:[…], case:[…], kind:[…], rules:[[ops, cases, any, kind, core, text, [[unit, quote]…], need]…]}  (numbers point into the lists; op -1 = every act)
        data/proc/rules_asks.json  the questions each rule answers, used only for its vectors
Stops if a quote no longer stands in the section it cites.
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data", "proc")


def norm(s):
    s = s.replace("״", '"').replace("׳", "'").replace("–", "-").replace("־", "-").replace("\xa0", " ")
    return re.sub(r"\s+", " ", s).strip()


def main():
    V = json.load(open(os.path.join(D, "rules_vocab.json"), encoding="utf-8"))
    op, cs, kd = list(V["op"]), list(V["case"]), list(V["kind"])
    units = {u["id"]: u for u in map(json.loads, open(os.path.join(D, "units.jsonl"), encoding="utf-8"))}
    text = {k: norm(u["title"] + " " + u["text"]) for k, u in units.items()}
    rows, asks, bad, seen = [], [], [], set()
    for p in sorted(glob.glob(os.path.join(D, "rules", "*.json"))):
        for r in json.load(open(p, encoding="utf-8")):
            if norm(r["t"]) in seen:
                continue
            seen.add(norm(r["t"]))
            for c in r["c"]:
                if c["u"] not in units or norm(c["q"]) not in text[c["u"]] or units[c["u"]]["status"] == "cancelled":
                    bad.append((os.path.basename(p), c["u"], c["q"][:80]))
            rows.append([[-1] if "*" in r["op"] else [op.index(o) for o in r["op"]], [cs.index(x) for x in r.get("case", [])], [cs.index(x) for x in r.get("any", [])],
                         kd.index(r["kind"]), int(r["core"]), r["t"].strip(), [[c["u"], norm(c["q"])] for c in r["c"]], r.get("need") or ""])
            asks.append(r["ask"])
    if bad:
        for b in bad[:40]:
            print("PROBLEM", b)
        sys.exit("quotes do not hold")
    cited = {c[0] for r in rows for c in r[6]}
    miss = [u["num"] for u in units.values() if u["num"] and u["status"] == "valid" and u["id"] not in cited]
    out = os.path.join(ROOT, "docs", "data", "rules.json")
    json.dump({"op": op, "case": cs, "kind": kd, "rules": rows}, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(asks, open(os.path.join(D, "rules_asks.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("rules", len(rows), "core", sum(r[4] for r in rows), "sections cited", len(cited), "valid sections without a rule", len(miss), miss[:30], "KB", os.path.getsize(out) // 1000)


if __name__ == "__main__":
    main()
