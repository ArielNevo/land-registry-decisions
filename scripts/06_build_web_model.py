"""Build the small semantic model the website runs in the browser, and the passage vectors it searches.

Model: intfloat/multilingual-e5-small (Xenova ONNX export, MIT licence). Most of its 118M parameters are a
250k-token embedding table for ~100 languages. We keep only the tokens Hebrew text and this corpus need,
then quantise to int8. The result runs in the browser with transformers.js: no server, no API, no cost.

Outputs:
  docs/models/e5-small-he/          config, tokenizer and onnx/model_quantized.onnx
  docs/data/passages.bin            uint32 triples (doc_index, start, length): offsets into docs/data/t/<id>.txt
  docs/data/passages.i4             4-bit vectors, two dimensions per byte, row-major [n, 384]
  docs/data/passages.scale.f32      one scale per row
  docs/data/passages.mean.f32       the mean vector [384]; a row is mean + scale * vector
Passages are cut by passages.py, the same cut the local RAG index uses.
Run (local model, so under the heavy-work guard):
  python3 ~/AI-Studio/scripts/heavy_guard.py --label "web model" -- .venv/bin/python scripts/06_build_web_model.py
"""
import hashlib
import json
import os
import re
import shutil
import sys
import time

import numpy as np
import onnx
from onnx import numpy_helper
import onnxruntime as ort
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import passages as PS  # noqa: E402
SRC = os.path.join(ROOT, ".cache", "e5-small-src")
WORK = os.path.join(ROOT, ".cache", "e5-small-work")
OUT = os.path.join(ROOT, "docs", "models", "e5-small-he")
DATA = os.path.join(ROOT, "docs", "data")
HEB = re.compile(r"[֐-׿]")
MAXLEN = 512


def trim(tok_json, used_ids):
    vocab = tok_json["model"]["vocab"]
    keep = set(used_ids) | {0, 1, 2, 3} | {t["id"] for t in tok_json.get("added_tokens", [])}
    for i, (piece, score) in enumerate(vocab):
        p = piece.replace("▁", "")
        if HEB.search(piece):                          # every Hebrew piece: queries may use words the corpus lacks
            keep.add(i)
        elif len(p) <= 1:                              # single characters keep any word spellable
            keep.add(i)
        elif re.fullmatch(r"[A-Za-z0-9]+", p) and i < 30000:   # frequent Latin/digit pieces
            keep.add(i)
    keep = sorted(keep)
    if tok_json["model"].get("unk_id") is not None and tok_json["model"]["unk_id"] not in keep:
        keep.append(tok_json["model"]["unk_id"]); keep.sort()
    old2new = {o: n for n, o in enumerate(keep)}
    tok_json["model"]["vocab"] = [vocab[i] for i in keep]
    if tok_json["model"].get("unk_id") is not None:
        tok_json["model"]["unk_id"] = old2new[tok_json["model"]["unk_id"]]
    for t in tok_json.get("added_tokens", []):
        t["id"] = old2new[t["id"]]
    pp = tok_json.get("post_processor") or {}
    for sp in (pp.get("special_tokens") or {}).values():
        sp["ids"] = [old2new[i] for i in sp["ids"]]
    return keep, tok_json


def embedder(model_path, tok_path):
    sess = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
    tok = Tokenizer.from_file(tok_path)
    tok.enable_truncation(MAXLEN)
    tok.enable_padding(pad_id=tok.token_to_id("<pad>"), pad_token="<pad>")
    names = [i.name for i in sess.get_inputs()]

    def embed(texts, bs=32, log=False):
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))      # similar lengths together: less padding
        res, t0 = np.zeros((len(texts), 384), dtype=np.float32), time.time()
        for k in range(0, len(texts), bs):
            enc = tok.encode_batch([texts[i] for i in order[k:k + bs]])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in names:
                feed["token_type_ids"] = np.zeros_like(ids)
            h = sess.run(None, feed)[0]
            v = (h * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
            res[order[k:k + bs]] = v / np.linalg.norm(v, axis=1, keepdims=True)
            if log and (k // bs) % 100 == 99:
                print(f"  {k + bs} / {len(texts)}  {time.time() - t0:.0f}s", flush=True)
        return res
    return embed


def main():
    os.makedirs(WORK, exist_ok=True)
    decisions = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
    cuts = PS.build(decisions)
    psg = [(*c, PS.text_of(decisions, c)) for c in cuts]
    print("passages", len(psg), flush=True)

    tok_json = json.load(open(os.path.join(SRC, "tokenizer.json"), encoding="utf-8"))
    tok_full = Tokenizer.from_file(os.path.join(SRC, "tokenizer.json"))
    sample = ["query: " + d["title"] for d in decisions] + ["passage: " + p[3] for p in psg]
    sample += ["query: " + w for w in json.load(open(os.path.join(DATA, "topics.json"), encoding="utf-8"))[0]["keywords"]]
    used = set()
    for e in tok_full.encode_batch(sample):
        used.update(e.ids)
    prev = os.path.join(WORK, "tokenizer.json")      # tokens kept last time stay, so the model and its vectors stay comparable
    if os.path.exists(prev):
        had = {p for p, _ in json.load(open(prev, encoding="utf-8"))["model"]["vocab"]}
        used.update(i for i, (p, _) in enumerate(tok_json["model"]["vocab"]) if p in had)
    keep, tok_trim = trim(tok_json, used)
    print("vocab", len(tok_json["model"]["vocab"]), "kept", len(keep), "used by corpus", len(used), flush=True)

    m = onnx.load(os.path.join(SRC, "onnx", "model.onnx"))
    emb_init = next(i for i in m.graph.initializer if i.dims and i.dims[0] == 250037)
    W = numpy_helper.to_array(emb_init)
    new = numpy_helper.from_array(W[np.array(keep)], emb_init.name)
    emb_init.CopyFrom(new)
    trimmed = os.path.join(WORK, "model_trimmed.onnx")
    onnx.save(m, trimmed)
    tok_trim_path = os.path.join(WORK, "tokenizer.json")
    json.dump(tok_trim, open(tok_trim_path, "w", encoding="utf-8"), ensure_ascii=False)

    q = os.path.join(WORK, "model_quantized.onnx")
    quantize_dynamic(trimmed, q, weight_type=QuantType.QUInt8, op_types_to_quantize=["MatMul", "Gather"])
    print("sizes MB: fp32-full", os.path.getsize(os.path.join(SRC, "onnx", "model.onnx")) // 2**20,
          "trimmed", os.path.getsize(trimmed) // 2**20, "int8", os.path.getsize(q) // 2**20, flush=True)

    # parity check against the original model
    full = embedder(os.path.join(SRC, "onnx", "model.onnx"), os.path.join(SRC, "tokenizer.json"))
    small = embedder(q, tok_trim_path)
    probe = ["query: מי משלם על תיקון הגג", "query: שכן שבנה על הרכוש המשותף", "query: חניה צמודה לדירה",
             "query: מחיקת הערת אזהרה", "query: elevator in a condominium"] + ["passage: " + p[3][:600] for p in psg[::400]]
    cos = (full(probe) * small(probe)).sum(1)
    print("parity cosine min/mean", round(float(cos.min()), 4), round(float(cos.mean()), 4), flush=True)

    # passage vectors with the browser model
    t0 = time.time()
    # a ruling's title (the parties' names) says nothing about its subject: rulings are embedded without it, as in 03_build_rag.py
    def text_for(p):
        r = decisions[p[0]]
        if r["source"] == "verdicts":
            return (r["summary"] or r["title"]) if p[1] < 0 else p[3]
        return ("" if p[1] < 0 else r["title"] + ". ") + p[3]
    texts = ["passage: " + text_for(p) for p in psg]
    keys = [hashlib.sha1(t.encode()).hexdigest() for t in texts]
    sha = hashlib.sha1(open(q, "rb").read()).hexdigest()
    kpath, vpath, V = os.path.join(WORK, "vectors.keys.json"), os.path.join(WORK, "vectors.f16.npy"), np.zeros((len(texts), 384), dtype=np.float32)
    old = {}
    if os.path.exists(kpath):                        # same model, same text: same vector as last time
        c = json.load(open(kpath))
        old = {k: i for i, k in enumerate(c["keys"])} if c["model"] == sha else {}
    if old:
        O = np.load(vpath).astype(np.float32)
        for i, k in enumerate(keys):
            if k in old:
                V[i] = O[old[k]] / np.linalg.norm(O[old[k]])
    todo = [i for i, k in enumerate(keys) if k not in old]
    print("to embed", len(todo), flush=True)
    if todo:
        V[todo] = small([texts[i] for i in todo], log=True)
    print("embedded", V.shape, f"{time.time() - t0:.0f}s", flush=True)
    np.save(vpath, V.astype(np.float16))
    json.dump({"model": sha, "keys": keys}, open(kpath, "w"))
    # 4 bits per dimension. All e5 vectors share one large common direction, so the mean is stored once and only the
    # difference from it is rounded: clip at 2.5 standard deviations, 15 levels around zero. The ranking is that of the
    # full vectors, because mean . query is the same number for every passage.
    mean = V.mean(0)
    R = V - mean
    scale = np.minimum(np.abs(R).max(1, keepdims=True), 2.5 * R.std(1, keepdims=True)) / 7.0
    V4 = np.clip(np.round(R / scale), -7, 7).astype(np.int8)
    packed = ((V4[:, 0::2] + 8).astype(np.uint8) << 4) | (V4[:, 1::2] + 8).astype(np.uint8)
    os.makedirs(os.path.join(OUT, "onnx"), exist_ok=True)
    shutil.copy(q, os.path.join(OUT, "onnx", "model_quantized.onnx"))
    shutil.copy(tok_trim_path, os.path.join(OUT, "tokenizer.json"))
    for f in ("config.json", "tokenizer_config.json", "special_tokens_map.json"):
        shutil.copy(os.path.join(SRC, f), os.path.join(OUT, f))
    packed.tofile(os.path.join(DATA, "passages.i4"))
    scale.astype(np.float32).tofile(os.path.join(DATA, "passages.scale.f32"))
    mean.astype(np.float32).tofile(os.path.join(DATA, "passages.mean.f32"))
    np.array([[d, 0 if a < 0 else a, 0 if a < 0 else b - a] for d, a, b, _ in psg], dtype=np.uint32).tofile(os.path.join(DATA, "passages.bin"))
    # does rounding to 4 bits change what is found? compare the first ten documents with full precision
    deq, n_docs = V4.astype(np.float32) * scale + mean, len(decisions)
    test = [i for i in range(0, n_docs, max(1, n_docs // 250))]
    qv = small(["query: " + (decisions[i].get("official_summary") or decisions[i]["title"])[:300] for i in test])
    owner = np.array([p[0] for p in psg])

    def top_docs(M, q, k=10):
        seen = []
        for t in np.argsort(-(M @ q))[:400]:
            if owner[t] not in seen:
                seen.append(int(owner[t]))
            if len(seen) == k:
                break
        return seen
    agree, hits, hits_full = [], 0, 0
    for j, i in enumerate(test):
        a, b = top_docs(V, qv[j]), top_docs(deq, qv[j])
        agree.append(len(set(a) & set(b)) / len(a))
        hits += i in b[:5]
        hits_full += i in a[:5]
    print("4-bit vs full precision, same documents in the first ten:", round(float(np.mean(agree)), 3), "| own document in the first five:", hits, "/", len(test), "full precision:", hits_full, flush=True)
    json.dump({"model": "intfloat/multilingual-e5-small (trimmed vocab, int8)", "vocab": len(keep), "dim": int(V.shape[1]),
               "passages": len(psg), "agreement_4bit_top10": float(np.mean(agree)), "parity_min": float(cos.min()), "parity_mean": float(cos.mean())},
              open(os.path.join(OUT, "build-info.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
