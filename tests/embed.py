"""Vectors of the exam questions, made with the very model the browser runs. Small, but a local model all the same:
  python3 ~/AI-Studio/scripts/heavy_guard.py --label "exam questions" -- .venv/bin/python tests/embed.py OUT.json FILE.json [FILE.json …]
FILE: a list of texts, or of objects with "q". A second run embeds only what is new."""
import importlib.util
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("m", os.path.join(ROOT, "scripts", "06_build_web_model.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
out, files = sys.argv[1], sys.argv[2:]
Q = json.load(open(out, encoding="utf-8")) if os.path.exists(out) else {}
new = list(dict.fromkeys(t for f in files for x in json.load(open(f, encoding="utf-8")) for t in [x if isinstance(x, str) else x["q"]] if t not in Q))
if new:
    d = os.path.join(ROOT, "docs", "models", "e5-small-he")
    emb = m.embedder(os.path.join(d, "onnx", "model_quantized.onnx"), os.path.join(d, "tokenizer.json"))
    for t in new:                                            # one at a time, as in the browser
        Q[t] = [round(float(x), 6) for x in emb(["query: " + t])[0]]
    json.dump(Q, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print("embedded", len(new), "of", len(Q))
