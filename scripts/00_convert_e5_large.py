"""One-off: turn the local ONNX copy of multilingual-e5-large into a half-precision safetensors file for the GPU (MPS).

Why: the corpus has ~10x more text than a typical portal; on the CPU the embedding step takes hours, on the GPU minutes.
The weights are the same; 03_build_rag.py checks that both versions give the same vectors (cosine > 0.999).
"""
import glob
import os
import re

import numpy as np
import onnx
from onnx import numpy_helper

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = glob.glob(os.path.join(ROOT, ".cache", "fastembed", "models--Qdrant--multilingual-e5-large-onnx", "onnx_snapshots", "*", "model.onnx"))[0]
m = onnx.load(src)
init = {i.name: i for i in m.graph.initializer}
out = {k: numpy_helper.to_array(v).astype(np.float16) for k, v in init.items() if re.match(r"(embeddings|encoder)\.", k)}
for n in m.graph.node:
    if n.op_type == "MatMul":
        w = next((i for i in n.input if i in init), None)
        if w:
            key = n.name.strip("/").rsplit("/", 1)[0].replace("/", ".") + ".weight"
            out[key] = numpy_helper.to_array(init[w]).T.astype(np.float16).copy()
dst = os.path.join(ROOT, ".cache", "e5-large-fp16.npz")
np.savez(dst, **out)
print(len(out), "tensors", os.path.getsize(dst) // 2**20, "MB")
print([k for k in out if "layer.0." in k])
