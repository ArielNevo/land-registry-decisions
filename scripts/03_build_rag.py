"""Embed every passage with multilingual-e5-large, on the GPU of the Mac (MPS).

Output (rag/):
  passages.json     [[doc_index, start, end], ...] (see passages.py); doc_index = line in data/corpus.jsonl
  embeddings.i8.npy int8 [n, 1024] + embeddings.scale.npy: the vectors, quantised per row
  model.json        model name + settings, so queries use the same model
Needs .cache/e5-large-fp16.npz (00_convert_e5_large.py). Run with a Python that has torch, through the heavy-work guard:
  python3 ~/AI-Studio/scripts/heavy_guard.py --label "e5-large embeddings" -- ~/AI-Studio/.venv/bin/python scripts/03_build_rag.py
"""
import glob
import hashlib
import json
import os
import sys
import time

import numpy as np
import torch
from tokenizers import Tokenizer
from transformers import XLMRobertaConfig, XLMRobertaModel

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import passages as PS  # noqa: E402

ROOT = os.path.dirname(HERE)
RAG = os.path.join(ROOT, "rag")
SNAP = glob.glob(os.path.join(ROOT, ".cache", "fastembed", "models--Qdrant--multilingual-e5-large-onnx", "snapshots", "*"))[0]


def load_model():
    cfg = XLMRobertaConfig(**{k: v for k, v in json.load(open(os.path.join(SNAP, "config.json"))).items() if k not in ("_name_or_path", "architectures", "torch_dtype", "transformers_version")})
    cfg._attn_implementation = "sdpa"
    model = XLMRobertaModel(cfg, add_pooling_layer=False)
    z = np.load(os.path.join(ROOT, ".cache", "e5-large-fp16.npz"))
    missing, unexpected = model.load_state_dict({k: torch.from_numpy(z[k]) for k in z.files}, strict=False)
    missing = [m for m in missing if "position_ids" not in m and "token_type_ids" not in m]
    assert not missing and not unexpected, (missing[:5], unexpected[:5])
    return model.half().to("mps").eval()


def main():
    os.makedirs(RAG, exist_ok=True)
    rows = [json.loads(l) for l in open(os.path.join(ROOT, "data", "corpus.jsonl"), encoding="utf-8")]
    P = PS.build(rows)
    print("documents", len(rows), "passages", len(P), flush=True)
    json.dump(P, open(os.path.join(RAG, "passages.json"), "w"), separators=(",", ":"))
    # A ruling's title is the parties' names or a case number with the office. It says nothing about the subject, and with it
    # the vectors grouped rulings by office, so rulings are embedded without it. Names and numbers are found by the word index.
    def text_for(p):
        r = rows[p[0]]
        if r["source"] == "verdicts":
            return (r["summary"] or r["title"]) if p[1] < 0 else PS.text_of(rows, p)
        return ("" if p[1] < 0 else r["title"] + ". ") + PS.text_of(rows, p)
    texts = ["passage: " + text_for(p) for p in P]
    # passages whose text did not change keep their vector from the last run
    keys = [hashlib.sha1(t.encode()).hexdigest() for t in texts]
    kpath, emb = os.path.join(ROOT, ".cache", "e5-large.keys.json"), np.zeros((len(texts), 1024), dtype=np.float32)
    todo = range(len(texts))
    if os.path.exists(kpath):
        old = {k: i for i, k in enumerate(json.load(open(kpath)))}
        O, S = np.load(os.path.join(RAG, "embeddings.i8.npy")), np.load(os.path.join(RAG, "embeddings.scale.npy"))
        for i, k in enumerate(keys):
            if k in old:
                v = O[old[k]] * S[old[k]]
                emb[i] = v / np.linalg.norm(v)
        todo = [i for i, k in enumerate(keys) if k not in old]
    print("to embed", len(todo), flush=True)
    tok = Tokenizer.from_file(os.path.join(SNAP, "tokenizer.json"))
    tok.enable_truncation(512)
    tok.no_padding()
    model = load_model() if todo else None
    ids = {i: e.ids for i, e in zip(todo, tok.encode_batch([texts[i] for i in todo]))}
    order = sorted(todo, key=lambda i: -len(ids[i]))      # similar lengths together: less padding
    t0, done, i = time.time(), 0, 0
    with torch.inference_mode():
        while i < len(order):
            L = len(ids[order[i]])
            bs = max(8, min(128, 24000 // L))
            b = order[i:i + bs]
            x = torch.full((len(b), L), 1, dtype=torch.long)
            for r, j in enumerate(b):
                x[r, :len(ids[j])] = torch.tensor(ids[j])
            mask = (x != 1)
            x, mask = x.to("mps"), mask.to("mps")
            h = model(input_ids=x, attention_mask=mask.long()).last_hidden_state.float()
            v = (h * mask[..., None]).sum(1) / mask.sum(1, keepdim=True)
            emb[b] = torch.nn.functional.normalize(v, dim=1).cpu().numpy()
            i += bs
            done += len(b)
            if (i // bs) % 40 == 0:
                torch.mps.empty_cache()
                print(f"{done}/{len(ids)}  {time.time() - t0:.0f}s", flush=True)
    assert np.isfinite(emb).all() and (np.abs(np.linalg.norm(emb, axis=1) - 1) < 1e-2).all()
    sc = np.abs(emb).max(1, keepdims=True) / 127
    np.save(os.path.join(RAG, "embeddings.i8.npy"), np.round(emb / sc).astype(np.int8))
    np.save(os.path.join(RAG, "embeddings.scale.npy"), sc.astype(np.float32))
    json.dump(keys, open(kpath, "w"))
    np.save(os.path.join(ROOT, ".cache", "probe.npy"), emb[:40])
    json.dump([t for t in texts[:40]], open(os.path.join(ROOT, ".cache", "probe.json"), "w"), ensure_ascii=False)
    json.dump({"model": "intfloat/multilingual-e5-large", "dim": 1024, "query_prefix": "query: ", "passage_prefix": "passage: ", "n_passages": len(P)},
              open(os.path.join(RAG, "model.json"), "w"), indent=2)
    print("done", emb.shape, f"{time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
