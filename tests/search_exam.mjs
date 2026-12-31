/* Does the site bring the right document? The page's own ranking (docs/js/rank.js), 68 questions written by readers who did not see the code.
   node tests/search_exam.mjs VECTORS.json [--words] [--show tune]     half "check" is never looked at one by one, only reported
   SITE=/other/checkout/ compares another version. found@10: how many of the right documents (up to ten) are in the first ten */
import fs from "node:fs";
import {D, ROOT, search, semantic} from "./load.mjs";
const [file, ...a] = process.argv.slice(2), show = a.includes("--show") ? a[a.indexOf("--show") + 1] : null, sem = a.includes("--words") ? null : semantic(file);
const X = JSON.parse(fs.readFileSync(ROOT + "tests/search_exam.json", "utf8")), T = {};
for (const x of X) {
  const {ids} = await search(sem, x.q), ok = new Set(x.ids), r = ids.findIndex(i => ok.has(i)) + 1 || Infinity, at = n => ids.slice(0, n).filter(i => ok.has(i)).length;
  for (const k of ["all", x.set, x.set + "/" + x.type]) { const t = T[k] ??= {n: 0, top1: 0, top3: 0, top10: 0, mrr: 0, "found@10": 0, listed: 0}; t.n++; t.top1 += r === 1; t.top3 += r <= 3; t.top10 += r <= 10; t.mrr += 1 / r; t["found@10"] += at(10) / Math.min(10, ok.size); t.listed += ids.filter(i => ok.has(i)).length / ok.size; }
  if (show === x.set) console.log(String(r).padStart(8), `${at(10)}/${ok.size}`, `[${x.type}]`, x.q, "\n         got", ids.slice(0, 5).map(i => (ok.has(i) ? "✓" : "") + i + " " + D.find(d => d.id === i).title.slice(0, 40)).join(" | "), "\n         want", x.ids.slice(0, 4).join(" "));
}
for (const t of Object.values(T)) for (const k of ["mrr", "found@10", "listed"]) t[k] = +(t[k] / t.n).toFixed(3);
console.table(T);
