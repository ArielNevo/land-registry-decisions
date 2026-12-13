/* Semantic search in the browser: a trimmed, int8 multilingual-e5-small stored in this repo (docs/models),
   run with transformers.js and onnxruntime-web (WASM), both served from this site (docs/vendor). No server, no API key. */
const REL = "v=1";   // bump on each release (also in index.html and the import URLs)
const LIB = new URL("../vendor/transformers/", import.meta.url).href;
const MODEL = "e5-small-he", DIM = 384;

export class Semantic {
  constructor() { this.state = "idle"; this.ext = null; this.P = null; }

  /** passage table and 4-bit vectors, unpacked to one signed byte per dimension */
  async loadVectors() {
    if (this.P) return;
    const get = f => fetch(`data/${f}?${REL}`).then(r => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); });
    const [meta, i4, sc, mean] = await Promise.all(["passages.bin", "passages.i4", "passages.scale.f32", "passages.mean.f32"].map(get));
    const U = new Uint8Array(i4), V = new Int8Array(U.length * 2);
    for (let i = 0; i < U.length; i++) { V[2 * i] = (U[i] >> 4) - 8; V[2 * i + 1] = (U[i] & 15) - 8; }
    this.P = {meta: new Uint32Array(meta), V, S: new Float32Array(sc), M: new Float32Array(mean), n: V.length / DIM};
  }

  /** onProgress(fraction 0..1) */
  async load(onProgress = () => {}) {
    if (this.ext) return this.ext;
    if (this._loading) return this._loading;
    this.state = "loading";
    this._loading = (async () => {
      try {
        const vectors = this.loadVectors();
        const T = await import(LIB + "transformers.min.js");
        T.env.allowRemoteModels = false;
        T.env.allowLocalModels = true;
        T.env.localModelPath = new URL("models/", document.baseURI).href;
        T.env.backends.onnx.wasm.wasmPaths = LIB;
        T.env.backends.onnx.wasm.numThreads = 1;                      // GitHub Pages is not cross-origin isolated
        const seen = {};
        const ext = await T.pipeline("feature-extraction", MODEL, {
          dtype: "q8", device: "wasm",
          progress_callback: e => {
            if (e.status === "progress" && e.total) {
              seen[e.file] = [e.loaded, e.total];
              const v = Object.values(seen), done = v.reduce((s, x) => s + x[0], 0), tot = v.reduce((s, x) => s + x[1], 0);
              onProgress(tot ? done / tot : 0);
            }
          },
        });
        await vectors;
        this.ext = ext;
        this.state = "ready";
        return this.ext;
      } catch (err) {
        console.warn("semantic model unavailable", err);
        this.state = "failed";
        this.ext = null;
        return null;
      }
    })();
    return this._loading;
  }

  async embed(texts, prefix) {
    const out = await this.ext(texts.map(t => prefix + t), {pooling: "mean", normalize: true});
    const dim = out.dims[out.dims.length - 1], data = out.data, res = [];
    for (let i = 0; i < texts.length; i++) res.push(data.slice(i * dim, (i + 1) * dim));
    return res;
  }

  /** the document a passage belongs to */
  doc(p) { return this.P.meta[p * 3]; }

  /** cosine of the query with every passage; returns [{p, s}] best first */
  search(qv, k = 400) {
    const {V, S, M, n} = this.P, scores = new Float32Array(n);
    let base = 0;                                                     // vectors are stored as the difference from their mean
    for (let j = 0; j < DIM; j++) base += M[j] * qv[j];
    for (let i = 0, o = 0; i < n; i++, o += DIM) {
      let s = 0;
      for (let j = 0; j < DIM; j++) s += V[o + j] * qv[j];
      scores[i] = base + s * S[i];
    }
    return Array.from(scores.keys()).sort((a, b) => scores[b] - scores[a]).slice(0, k).map(p => ({p, s: scores[p]}));
  }

  /** [start, end] in the document's text; null for the passage that holds the title and the summary */
  range(p) { const a = this.P.meta[p * 3 + 1], n = this.P.meta[p * 3 + 2]; return n ? [a, a + n] : null; }
}

/** split text into readable sentences */
export function sentences(text) {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?;:])\s+(?=[א-ת"(0-9])/)
    .map(s => s.trim().replace(/^\d{1,3}\.\s+/, "")).filter(s => s.length >= 55 && s.length <= 420 && /[א-ת]{3}/.test(s) && !/[:;]$/.test(s));
}
