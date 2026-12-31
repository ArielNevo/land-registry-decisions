/* The procedures tab, 80 questions by readers who saw only the sources: short everyday words, cases, words the book does not use, and matters it does not settle.
   node tests/proc_exam.mjs VECTORS.json [--words] [--show tune]      SITE=/other/checkout/ compares another version */
import fs from "node:fs";
import {ROOT, procedures} from "./load.mjs";
import {clauses} from "../docs/js/procsearch.js";
const [file, ...a] = process.argv.slice(2), show = a.includes("--show") ? a[a.indexOf("--show") + 1] : null, X = JSON.parse(fs.readFileSync(ROOT + "tests/proc_exam.json", "utf8"));
if (file === "--texts") { console.log(JSON.stringify([...new Set(X.flatMap(x => [x.q, ...clauses(x.q)]))])); process.exit(); }
const {S, P, embed} = await procedures(a.includes("--words") ? null : file), T = {};
for (const x of X) {
  const r = await S.ask(x.q, embed), ids = r.picks.map(p => P.units[p.i].id), must = new Set(x.must), good = new Set([...x.must, ...x.ok]), cites = i => new Set(P.qa[i].a.flatMap(p => p.c.map(c => c.u)));
  const shown = r.level === "weak" ? [] : r.prepared, on = p => [...cites(p.i)].some(u => must.has(u)), seen = new Set([...ids, ...shown.flatMap(p => [...cites(p.i)])]);
  const y = x.type === "silent" ? {silent: 1, "says so": r.level === "weak" || r.doubt ? 1 : 0} : {n: 1, "section 1st": good.has(ids[0]) ? 1 : 0, "in 3": ids.slice(0, 3).some(i => good.has(i)) ? 1 : 0, "all needed": x.must.every(m => seen.has(m)) ? 1 : 0, "answer 1st": shown.length && on(shown[0]) ? 1 : 0, "in 4": shown.some(on) ? 1 : 0, "wrongly silent": r.level === "weak" ? 1 : 0, doubt: r.doubt ? 1 : 0};
  for (const k of ["all", x.set, x.set + "/" + x.type]) { const t = T[k] ??= {}; for (const [c, v] of Object.entries(y)) t[c] = (t[c] || 0) + v; }
  if (show === x.set) console.log(`\n[${x.type}] ${x.q}\n   ${r.level}${r.doubt ? " doubt" : ""}  must ${x.must} | got ${ids.map(i => (good.has(i) ? "✓" : "") + i).join(" ")}\n${shown.map(p => `   ${on(p) ? "✓" : " "} ${p.score.toFixed(2)} ${P.qa[p.i].q}`).join("\n")}`);
}
console.table(T);
