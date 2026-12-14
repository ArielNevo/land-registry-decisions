// Checks the prebuilt index against a brute-force scan of the texts.  Run: node tests/engine.test.mjs
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const {Engine, tokenize, hlRegex} = await import(path.join(root, "docs/js/engine.js"));
const rows = fs.readFileSync(path.join(root, "data/corpus.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l));
const D = rows.map(r => ({id: r.id, title: r.title, summary: r.summary, who: (r.parties || []).join(" ") + " " + (r.lawyers || "")}));
const E = new Engine(D);
let t = performance.now();
await E.open(fs.readFileSync(path.join(root, "docs/data/index.bin")).buffer.slice(0));
console.log("open ms", Math.round(performance.now() - t), "words", E.words.length);
await E.openPositions(fs.readFileSync(path.join(root, "docs/data/pos.bin")).buffer.slice(0));
const all = {prefix: true, suffix: true, derive: true, substring: false, fuzzy: false, field: "all"}, one = {...all, prefix: false, suffix: false, derive: false};
const toks = rows.map(r => tokenize(r.text));
let bad = 0;
const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", name, extra); };
for (const w of ["חניה", "מעלית", "מרפסת", "תמא", "רטיבות", "כלב"]) {
  const want = toks.filter(a => a.includes(w)).length, r = E.run("=" + w, one);
  const got = [...r.hl.occ].filter(([d, n]) => n > 0).length;
  check(`word ${w}`, got === want, `${got}/${want}`);
}
for (const [a, b] of [["נזילה", "נזילות"], ["דירות", "דירה"], ["הערה", "הערת"]]) {
  const f = E.expand(a, all);
  check(`${a} finds ${b}`, f.has(b) && !E.expand(a, one).has(b) && E.run(a, all).scores.size >= E.run("=" + b, one).scores.size);
}
for (const ph of ["רכוש משותף", "הסגת גבול", "צו מניעה קבוע", "תקנון מוסכם"]) {
  const p = tokenize(ph), want = toks.map((a, d) => { let n = 0; for (let i = 0; i + p.length <= a.length; i++) if (p.every((x, j) => a[i + j] === x)) n++; return n ? d : -1; }).filter(d => d >= 0);
  const r = E.run(`"${ph}"`, one), got = new Set(r.scores.keys());
  check(`phrase ${ph}`, want.every(d => got.has(d)), `${got.size} (text only: ${want.length})`);
}
for (const q of ["דייר", "הצמדה", "כלב", "תמ\"א 38", "מעלית*", "חניה OR חנייה", "חניה -מעלית", "כותרת:נציגות", "בית המשותף גג"]) {
  t = performance.now(); const r = E.run(q, all);
  console.log(q, "→", r.scores.size, "docs", Math.round(performance.now() - t) + "ms", r.hl.forms.slice(0, 2).map(f => f.forms.slice(0, 9).map(x => x.join(":")).join(" ")).join(" | "));
}
t = performance.now(); console.log("suggest מפסקח →", E.suggest("מפסקח"), "נציגת →", E.suggest("נציגטת"), Math.round(performance.now() - t) + "ms");
console.log("highlight", "בבית לפי תמ\"א 38 והדיירים".match(hlRegex(E.run('תמ"א דייר', all).hl)));
process.exit(bad ? 1 : 0);
