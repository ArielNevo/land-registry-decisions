"""Vectors for the procedures tab, made with the very model the browser runs (docs/models/e5-small-he), so nothing else has to be rebuilt.

Rows: kind 0 = a passage of a section's text, 1 = its plain-language gist with the title, 2 = a prepared question (and each of its other wordings),
      3 = a question that the section answers (data/proc/asks.json, used only for finding it)
Rows of rules.vec: kind 0 = a single rule (scripts/05d_rules.py), 1 = a condition of it that has no mark, 3 = a question that it answers
Out : docs/data/proc.vec, docs/data/rules.vec   uint32 n · float32 mean[384] · float32 scale[n] · uint16 (kind, index)[n] · 4-bit rows
Run under the heavy-work guard: python3 ~/AI-Studio/scripts/heavy_guard.py --label "proc vectors" -- .venv/bin/python scripts/06b_proc_vectors.py
"""
import importlib.util
import json
import os
import re
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("wm", os.path.join(ROOT, "scripts", "06_build_web_model.py"))
WM = importlib.util.module_from_spec(spec)
spec.loader.exec_module(WM)
D = os.path.join(ROOT, "docs", "data")
MODEL = os.path.join(ROOT, "docs", "models", "e5-small-he")


def cut(t, size=700):
    out, cur = [], ""
    for p in re.split(r"\n|(?<=[.;]) (?=[א-ת\"(])", t):
        if cur and len(cur) + len(p) > size:
            out.append(cur)
            cur = ""
        cur += (" " if cur else "") + p.strip()
    return out + ([cur] if cur else [])


def embed_texts(path):
    """vectors of the exam questions, for tests/proc_eval.mjs"""
    T = json.load(open(path, encoding="utf-8"))
    V = WM.embedder(os.path.join(MODEL, "onnx", "model_quantized.onnx"), os.path.join(MODEL, "tokenizer.json"))(["query: " + t for t in T])
    V.astype(np.float32).tofile(path.replace(".texts.json", ".vec"))
    print("embedded", V.shape)


def main():
    P, T = json.load(open(os.path.join(D, "proc.json"), encoding="utf-8")), json.load(open(os.path.join(D, "proc-text.json"), encoding="utf-8"))
    rows = []
    for i, u in enumerate(P["units"]):
        if u["s"] in ("heading", "cancelled"):
            continue
        rows += [(0, i, "passage: " + u["t"] + ". " + c) for c in cut(T.get(u["id"], ""))]
        if u["g"]:
            rows.append((1, i, "passage: " + u["t"] + ". " + u["g"]))
    for i, x in enumerate(P["qa"]):
        rows += [(2, i, "query: " + s) for s in [x["q"], *x["alts"]]]
    asks = json.load(open(os.path.join(ROOT, "data", "proc", "asks.json"), encoding="utf-8"))
    at = {u["id"]: i for i, u in enumerate(P["units"])}
    rows += [(3, at[k], "query: " + q) for k, v in asks.items() for q in v]
    pack(rows, "proc.vec")
    rules()


def rules():
    f = os.path.join(D, "rules.json")
    if not os.path.exists(f):
        return
    R, A = json.load(open(f, encoding="utf-8"))["rules"], json.load(open(os.path.join(ROOT, "data", "proc", "rules_asks.json"), encoding="utf-8"))
    pack([(0, i, "passage: " + r[5]) for i, r in enumerate(R)] + [(1, i, "query: " + r[7]) for i, r in enumerate(R) if r[7]] + [(3, i, "query: " + q) for i, qs in enumerate(A) for q in qs], "rules.vec")


def pack(rows, name):
    V = WM.embedder(os.path.join(MODEL, "onnx", "model_quantized.onnx"), os.path.join(MODEL, "tokenizer.json"))([r[2] for r in rows])
    mean = V.mean(0)
    R = V - mean
    scale = np.minimum(np.abs(R).max(1, keepdims=True), 2.5 * R.std(1, keepdims=True)) / 7.0
    Q = np.clip(np.round(R / scale), -7, 7).astype(np.int8)
    packed = ((Q[:, 0::2] + 8).astype(np.uint8) << 4) | (Q[:, 1::2] + 8).astype(np.uint8)
    with open(os.path.join(D, name), "wb") as fh:
        fh.write(np.array([len(rows)], dtype=np.uint32).tobytes() + mean.astype(np.float32).tobytes() + scale.astype(np.float32).ravel().tobytes()
                 + np.array([[k, i] for k, i, _ in rows], dtype=np.uint16).tobytes() + packed.tobytes())
    print("rows", len(rows), name, "KB", os.path.getsize(os.path.join(D, name)) // 1000)


if __name__ == "__main__":
    embed_texts(sys.argv[2]) if sys.argv[1:2] == ["--embed"] else rules() if sys.argv[1:2] == ["--rules"] else main()
