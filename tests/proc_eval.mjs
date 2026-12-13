/* Exam of the procedures tab: questions written by someone who did not see the prepared answers (tests/proc_eval.json).
   node tests/proc_eval.mjs --texts > .cache/proc_eval.texts.json      what has to be embedded
   .venv/bin/python scripts/06b_proc_vectors.py --embed .cache/proc_eval.texts.json     (under the heavy-work guard)
   node tests/proc_eval.mjs [--words] [--show] [--half tune|exam]      */
import fs from "node:fs";
import {Engine} from "../docs/js/engine.js";
import * as P from "../docs/js/procsearch.js";
const root = new URL("../", import.meta.url).pathname.replace(/%[0-9A-F]{2}/g, m => m), dec = p => decodeURIComponent(root) + p, arg = process.argv.slice(2);
const E = JSON.parse(fs.readFileSync(dec("tests/proc_eval.json"), "utf8")), D = JSON.parse(fs.readFileSync(dec("docs/data/proc.json"), "utf8"));
if (arg.includes("--texts")) { console.log(JSON.stringify([...new Set(E.flatMap(e => [e.q, ...P.clauses(e.q)]))])); process.exit(); }
const ab = f => { const b = fs.readFileSync(dec(f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const eng = new Engine(D.units.map(u => ({...u, title: u.t, summary: "", case: u.n || ""}))); await eng.open(ab("docs/data/proc-index.bin"));
export const S = new P.ProcSearch(D.units, D.qa, eng);
let embed = null;
if (!arg.includes("--words")) {
  S.vec = new P.Vectors(ab("docs/data/proc.vec"));
  const T = JSON.parse(fs.readFileSync(dec(".cache/proc_eval.texts.json"), "utf8")), v = new Float32Array(ab(".cache/proc_eval.vec")), at = new Map(T.map((t, i) => [t, i]));
  embed = async ts => ts.map(t => { if (!at.has(t)) throw new Error("not embedded: " + t); const i = at.get(t) * 384; return v.subarray(i, i + 384); });
}
const cites = i => new Set(D.qa[i].a.flatMap(p => p.c.map(c => c.u)));
export async function exam(list) {
  const R = [];
  for (const e of list) {
    const r = await S.ask(e.q, embed), ids = r.picks.map(p => D.units[p.i].id), seen = new Set([...ids, ...r.prepared.flatMap(p => [...cites(p.i)]), ...r.related.map(x => D.units[x.i].id)]), good = new Set([...e.must, ...e.ok]);
    const on = p => e.must.some(m => cites(p.i).has(m)), shown = r.level === "weak" ? [] : r.prepared;
    R.push({e, r, found: e.must.filter(m => seen.has(m)).length, section: ids.slice(0, 3).some(i => good.has(i)), first: shown.length > 0 && on(shown[0]), four: shown.some(on), shown});
  }
  return R;
}
const of = (l, f) => `${l.filter(f).length}/${l.length}`;
export function report(R) {
  for (const k of ["simple", "complex", "silent", "off"]) {
    const x = R.filter(y => y.e.kind === k); if (!x.length) continue;
    if (k === "simple" || k === "complex") console.log(k.padEnd(8), "a right section in the first three:", of(x, y => y.section), "| all needed sections on the page:", of(x, y => y.found === y.e.must.length), "| a prepared question on a needed section is offered first:", of(x, y => y.first), "among four:", of(x, y => y.four), "| wrongly said nothing was found:", of(x, y => y.r.level === "weak"));
    else console.log(k.padEnd(8), "answer shown without asking (must be 0):", of(x, y => y.r.sure), "| said nothing explicit was found:", of(x, y => y.r.level === "weak"), "| warned that it may be missing:", of(x, y => y.r.level !== "weak" && y.r.doubt), "| offered questions with no warning:", of(x, y => y.shown.length > 0 && !y.r.doubt));
  }
}
if (process.argv[1].endsWith("proc_eval.mjs")) {
  const h = arg[arg.indexOf("--half") + 1], list = arg.includes("--half") ? E.filter((_, i) => (i % 2 === 0) === (h === "tune")) : E, R = await exam(list);
  report(R);
  if (arg.includes("--show")) for (const x of R) console.log(`\n[${x.e.kind}] ${x.e.q}\n   ${x.r.level}${x.r.doubt ? " doubt" : ""} ${x.four ? "✓" : "–"}\n${x.shown.map(p => `   ${p.score.toFixed(2)} ${D.qa[p.i].q}`).join("\n")}\n   must ${x.e.must} | got ${x.r.picks.map(p => D.units[p.i].id)}`);
}
