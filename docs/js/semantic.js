/* Semantic search in the browser: a trimmed, int8 multilingual-e5-small stored in this repo (docs/models),
   run with transformers.js and onnxruntime-web (WASM), both served from this site (docs/vendor). No server, no API key. */
const REL = "v=10";   // bump on each release (also in index.html and the import URLs)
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

  /** model and passage vectors, for the main search. onProgress(fraction 0..1) */
  async load(onProgress = () => {}) {
    if (this.state === "ready") return this.ext;
    if (this._all) return this._all;
    this.state = "loading";
    return this._all = (async () => {
      const [ext, ok] = await Promise.all([this.loadModel(onProgress), this.loadVectors().then(() => true, () => false)]);
      this.state = ext && ok ? "ready" : "failed";
      if (this.state === "failed") this._all = null;
      return this.state === "ready" ? ext : null;
    })();
  }

  /** the language model alone (the procedures tab brings its own, much smaller, vectors) */
  async loadModel(onProgress = () => {}) {
    (this._listeners ??= []).push(onProgress);
    return this._loading ??= (async () => {
      for (let n = 0; n < 3; n++) try {                               // the host sometimes answers 503 for a moment; a browser may remember a failed import, hence the query
        if (n) await new Promise(r => setTimeout(r, 1200 * n));
        await this.start({lib: LIB + "transformers.min.js" + (n ? "?retry=" + n : ""), models: new URL("models/", document.baseURI).href, model: MODEL});
        return this.ext = true;
      } catch (err) {
        console.warn("semantic model unavailable", err);
        this.worker?.terminate(); this.worker = null;
      }
      this._loading = null;                                           // the next question may try again
      return null;
    })();
  }

  /** the model lives in a worker: the page can scroll and answer taps while it computes */
  start(load) {
    const w = this.worker = new Worker(new URL("sem-worker.js?" + REL, import.meta.url), {type: "module"}), wait = this._wait = new Map();
    this._n = 0;
    const fail = e => { for (const [, f] of wait) f[1](new Error(e?.message || "worker")); wait.clear(); };
    w.onerror = fail;
    w.onmessage = ({data: m}) => {
      if (m.progress !== undefined) { this._listeners.forEach(f => f(m.progress)); return; }
      const f = wait.get(m.id); wait.delete(m.id);
      m.error ? f?.[1](new Error(m.error)) : f?.[0](m);
    };
    return this.ask({load});
  }
  ask(m) { return new Promise((ok, no) => { const id = ++this._n; this._wait.set(id, [ok, no]); this.worker.postMessage({...m, id}); }); }

  async embed(texts, prefix) {
    const {data, dim} = await this.ask({texts: texts.map(t => prefix + t)}), res = [];
    for (let i = 0; i < texts.length; i++) res.push(data.slice(i * dim, (i + 1) * dim));
    return res;
  }

  /** one text at a time, remembered: the same sentence always gets the same vector, and a change of filter costs nothing */
  async one(text, prefix) {
    const k = prefix + text, m = this._mem ??= new Map();
    if (!m.has(k)) { if (m.size > 4000) m.clear(); m.set(k, this.embed([text], prefix).then(x => x[0], e => { m.delete(k); throw e; })); }
    return m.get(k);
  }

  /** the document a passage belongs to */
  doc(p) { return this.P.meta[p * 3]; }

  /** every document by its best passage, best first: [{d, p, s, near, top}]. near: up to three passages for the quotes;
      top: the passage is among the 400 closest in the whole collection, which is the list without a filter */
  rank(qv, k = 400) {
    const {V, S, M, n} = this.P, scores = new Float32Array(n), out = [], seen = new Map();
    let base = 0;                                                     // vectors are stored as the difference from their mean
    for (let j = 0; j < DIM; j++) base += M[j] * qv[j];
    for (let i = 0, o = 0; i < n; i++, o += DIM) {
      let s = 0;
      for (let j = 0; j < DIM; j++) s += V[o + j] * qv[j];
      scores[i] = base + s * S[i];
    }
    const order = new Uint32Array(n).map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
    order.forEach((p, i) => {
      const d = this.doc(p), x = seen.get(d), top = i < k;
      if (!x) { const y = {d, p, s: scores[p], near: [p], top}; seen.set(d, y); out.push(y); }
      else if (x.near.length < 3 && x.top === top) x.near.push(p);
    });
    return out;
  }

  /** [start, end] in the document's text; null for the passage that holds the title and the summary */
  range(p) { const a = this.P.meta[p * 3 + 1], n = this.P.meta[p * 3 + 2]; return n ? [a, a + n] : null; }
}

/** split text into readable sentences */
export function sentences(text) {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?;:])\s+(?=[א-ת"(0-9])/)
    .map(s => s.trim().replace(/^\d{1,3}\.\s+/, "")).filter(s => s.length >= 55 && s.length <= 420 && /[א-ת]{3}/.test(s) && !/[:;]$/.test(s));
}
