/* The language model runs here, in its own thread, so the page stays responsive while it thinks. Nothing leaves the browser. */
import {heavy, forgetOld} from "./heavy.js?v=12";
import {SIZE} from "./hashes.js?v=12";
let ext = null;
async function load({lib, models, model}) {
  const WASM = "vendor/transformers/ort-wasm-simd-threaded.jsep.wasm", big = [WASM, `models/${model}/onnx/model_quantized.onnx`, `models/${model}/tokenizer.json`];
  const all = big.reduce((a, f) => a + SIZE[f], 0), got = {}, tell = f => n => { got[f] = n; postMessage({progress: Math.min(1, Object.values(got).reduce((a, x) => a + x, 0) / all)}); };
  const take = f => heavy(f, big.includes(f) ? tell(f) : null).then(b => { if (big.includes(f)) tell(f)(SIZE[f]); return b; });
  const files = new Map(), of = url => { const i = String(url).indexOf(`models/${model}/`); return i < 0 ? null : String(url).slice(i).replace(/\?.*$/, ""); };
  const [T, wasm] = await Promise.all([import(lib), take(WASM), ...big.slice(1).map(f => { files.set(f, take(f)); return files.get(f); })]);
  T.env.allowRemoteModels = false;
  T.env.allowLocalModels = true;
  T.env.localModelPath = models;
  T.env.useBrowserCache = false;                                // the files are kept by heavy.js, by their content
  T.env.useCustomCache = true;
  T.env.customCache = {
    async match(url) {
      const f = of(url); if (!f) return undefined;
      try { return new Response(await (files.get(f) || take(f))); } catch { return undefined; }              // an optional file the model does not have
    },
    async put() {},
  };
  T.env.backends.onnx.wasm.wasmPaths = lib.replace(/[^/]*$/, "");
  T.env.backends.onnx.wasm.wasmBinary = wasm;
  T.env.backends.onnx.wasm.numThreads = 1;                      // GitHub Pages is not cross-origin isolated
  ext = await T.pipeline("feature-extraction", model, {dtype: "q8", device: "wasm"});
  files.clear(); forgetOld();
}
onmessage = async ({data: m}) => {
  try {
    if (m.load) { await load(m.load); postMessage({id: m.id, ok: true}); return; }
    const out = await ext(m.texts, {pooling: "mean", normalize: true}), data = new Float32Array(out.data);
    postMessage({id: m.id, data, dim: out.dims[out.dims.length - 1]}, [data.buffer]);
  } catch (err) { postMessage({id: m.id, error: String(err?.message || err)}); }
};
