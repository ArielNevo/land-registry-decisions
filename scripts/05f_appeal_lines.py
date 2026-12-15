#!/usr/bin/env python3
"""Two sentences from every appeal decision, copied as they are: what the appeal is about, and why it was decided so.
They replace the opening paragraph on the result card, which is often only a description of the property.
Writes docs/data/appeal-lines.json: {id: [about, reason]}; an empty string where no sentence is clear enough.
"""
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent

SPLIT = re.compile(r'(?<=[.!?])\s+(?=[א-ת"(0-9])')
NUMB = re.compile(r'^\s*\(?(?:\d{1,3}|[א-ת])[.)]\s*')
def sentences(t):
    out, cur = [], ""
    for line in t.split("\n"):                                     # a line that does not end a sentence goes on in the next one
        line = line.strip()
        if not line: continue
        if cur and not NUMB.match(line) and not re.search(r'[.:;!?]"?$', cur): cur += " " + line
        else:
            if cur: out.append(cur)
            cur = line
    out.append(cur)
    return [NUMB.sub("", re.sub(r"\s+", " ", s)).strip() for p in out for s in SPLIT.split(p)]


def main():
    """data/appeal_lines.json holds the choice: a language model read every decision and returned the NUMBERS of two sentences,
    so the words are always the decision's own. Here each sentence is checked against the text before it is published."""
    L = json.loads((ROOT / "data/appeal_lines.json").read_text("utf-8")); out = {}; bad = []
    for k, v in L.items():
        s = set(sentences((ROOT / "docs/data/t" / f"{k}.txt").read_text("utf-8")))
        out[k] = [x if x in s else "" for x in v]
        bad += [k for x in v if x and x not in s]
    (ROOT / "docs/data/appeal-lines.json").write_text(json.dumps({k: v for k, v in out.items() if any(v)}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(len(out), "appeals; about:", sum(1 for v in out.values() if v[0]), "reason:", sum(1 for v in out.values() if v[1]), "not in the text any more:", bad)
    sys.exit(bool(bad))
if __name__ == "__main__": main()
