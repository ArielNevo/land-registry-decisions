#!/usr/bin/env python3
"""docs/js/hashes.js: the content id of every large file, so browsers keep it across releases (docs/js/heavy.js).

    python3 scripts/hash_files.py            # after any data or model build
    python3 scripts/hash_files.py --check    # exit 1 if a file changed and its id did not
"""
import hashlib
import json
import pathlib
import sys

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
MODEL = "models/e5-small-he"
FILES = ["data/index.bin", "data/pos.bin", "data/passages.bin", "data/passages.i4", "data/passages.scale.f32", "data/passages.mean.f32", "data/proc.vec",
         *(f"{MODEL}/{f}" for f in ("config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "onnx/model_quantized.onnx")),
         "vendor/transformers/ort-wasm-simd-threaded.jsep.wasm"]


def text():
    h = {f: hashlib.sha256((DOCS / f).read_bytes()).hexdigest()[:20] for f in FILES}
    size = {f: (DOCS / f).stat().st_size for f in FILES}
    return "/* written by scripts/hash_files.py */\nexport const HASH = " + json.dumps(h, indent=1) + ";\nexport const SIZE = " + json.dumps(size, indent=1) + ";\n"


if __name__ == "__main__":
    out, new = DOCS / "js/hashes.js", text()
    same = out.exists() and out.read_text() == new
    if "--check" in sys.argv:
        print("hashes.js:", "every id matches its file" if same else "OUT OF DATE, run scripts/hash_files.py")
        sys.exit(0 if same else 1)
    out.write_text(new)
    print(f"hashes.js: {len(FILES)} files" + (", nothing changed" if same else ""))
