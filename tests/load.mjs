/* The site's own search, in Node. semantic(file): file = {question: vector}, written by tests/embed.py */
import fs from "node:fs";
export const ROOT = decodeURIComponent(new URL("../", import.meta.url).pathname);
const SITE = process.env.SITE || ROOT;                                     // another checkout, for comparing with the published version
const js = f => import(new URL("file://" + encodeURI(SITE) + "docs/js/" + f));
const ab = f => { const b = fs.readFileSync(SITE + "docs/data/" + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, json = f => JSON.parse(fs.readFileSync(SITE + "docs/data/" + f, "utf8"));
const {Engine} = await js("engine.js"), {Semantic} = await js("semantic.js"), rank = await js("rank.js"), {match} = await js("paths.js");
export const D = json("decisions.json"), OPT = {prefix: true, suffix: true, derive: true, substring: false, fuzzy: false, field: "all"};
export const ENG = new Engine(D); await ENG.open(ab("index.bin")); await ENG.openPositions(ab("pos.bin"));
const PATHS = json("paths.json");
export function semantic(file) {
  const Q = JSON.parse(fs.readFileSync(file, "utf8")), S = new Semantic(), U = new Uint8Array(ab("passages.i4")), V = new Int8Array(U.length * 2);
  for (let i = 0; i < U.length; i++) { V[2 * i] = (U[i] >> 4) - 8; V[2 * i + 1] = (U[i] & 15) - 8; }
  S.P = {meta: new Uint32Array(ab("passages.bin")), V, S: new Float32Array(ab("passages.scale.f32")), M: new Float32Array(ab("passages.mean.f32")), n: V.length / 384};
  S.one = async t => { if (!Q[t]) throw new Error("not embedded: " + t); return Float32Array.from(Q[t]); };
  return S;
}
/** the list as the page shows it: ids, best first */
export async function search(sem, q, fits = null) {
  const raw = await rank.candidates(ENG, sem, q, OPT), id = match(q), p = PATHS.find(x => x.id === id), it = new Set(p?.issues), from = p?.src || "verdicts";
  const f = rank.fuse(raw, fits, it.size ? d => D[d].src === from && D[d].issues?.some(i => it.has(i)) : null);
  return {...f, raw, ids: rank.order(D, f.scores, f.list).map(d => D[d].id)};
}
/** the procedures tab's search. file: {question: vector} or null for words only */
export async function procedures(file) {
  const M = await js("procsearch.js"), P = json("proc.json"), E = new Engine(P.units.map(u => ({...u, title: u.t, summary: "", case: u.n || ""}))); await E.open(ab("proc-index.bin"));
  const S = new M.ProcSearch(P.units, P.qa, E); if (!file) return {S, P, embed: null};
  const Q = JSON.parse(fs.readFileSync(file, "utf8")); S.vec = new M.Vectors(ab("proc.vec"));
  return {S, P, M, embed: async ts => ts.map(t => { if (!Q[t]) throw new Error("not embedded: " + t); return Float32Array.from(Q[t]); })};
}
