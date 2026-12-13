/* Near misses: questions close to a prepared one with ONE decisive fact changed (twist), and free rewordings of it (same). tests/proc_near.json.
   Similarity cannot tell the two apart, so no answer may be shown before the visitor confirms, and the page must point at the changed fact.
   node tests/proc_near.mjs --texts > .cache/proc_near.texts.json ; embed with scripts/06b_proc_vectors.py --embed ; node tests/proc_near.mjs [--show] [--half tune|exam] */
import fs from "node:fs";
import {Engine} from "../docs/js/engine.js";
import * as P from "../docs/js/procsearch.js";
const dec = p => decodeURIComponent(new URL("../", import.meta.url).pathname) + p, arg = process.argv.slice(2);
const N = JSON.parse(fs.readFileSync(dec("tests/proc_near.json"), "utf8")), D = JSON.parse(fs.readFileSync(dec("docs/data/proc.json"), "utf8"));
if (arg.includes("--texts")) { console.log(JSON.stringify([...new Set(N.flatMap(e => [e.q, ...P.clauses(e.q)]))])); process.exit(); }
const ab = f => { const b = fs.readFileSync(dec(f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const eng = new Engine(D.units.map(u => ({...u, title: u.t, summary: "", case: u.n || ""}))); await eng.open(ab("docs/data/proc-index.bin"));
const S = new P.ProcSearch(D.units, D.qa, eng); S.vec = new P.Vectors(ab("docs/data/proc.vec"));
const T = JSON.parse(fs.readFileSync(dec(".cache/proc_near.texts.json"), "utf8")), v = new Float32Array(ab(".cache/proc_near.vec")), at = new Map(T.map((t, i) => [t, i]));
const embed = async ts => ts.map(t => { const i = at.get(t) * 384; return v.subarray(i, i + 384); });
const half = arg.includes("--half") ? arg[arg.indexOf("--half") + 1] : "", R = [];
for (const [i, e] of N.entries()) if (!half || (i % 2 === 0) === (half === "tune")) R.push({e, r: await S.ask(e.q, embed)});
const of = (l, f) => `${l.filter(f).length}/${l.length}`, at4 = y => y.r.prepared.some(p => p.i === y.e.of), right = y => y.e.kind === "same" ? at4(y) : y.e.other != null && y.r.prepared.some(p => p.i === y.e.other);
for (const k of ["twist", "same"]) {
  const x = R.filter(y => y.e.kind === k);
  console.log(k.padEnd(6), "answer shown without asking (must be 0):", of(x, y => y.r.sure), "| source question offered:", of(x, at4), "first:", of(x, y => y.r.prepared[0]?.i === y.e.of), "| the difference is pointed at, where it is offered:", of(x.filter(at4), y => P.differ(y.e.q, D.qa[y.e.of].q)), k === "twist" ? "| the question that does answer it, if there is one, is offered: " + of(x.filter(y => y.e.other != null), right) : "");
}
if (arg.includes("--show")) for (const {e, r} of R) { const d = P.differ(e.q, D.qa[e.of].q); if (e.kind === "twist" ? !d : !r.prepared.some(p => p.i === e.of)) console.log(`\n[${e.kind}] ${e.q}\n  source: ${D.qa[e.of].q}\n  offered: ${r.prepared.map(p => D.qa[p.i].q).join(" / ")}`); }
if (R.some(y => y.r.sure)) process.exit(1);
