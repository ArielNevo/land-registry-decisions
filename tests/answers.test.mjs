/* Prepared answers must fit every wording they are shown for: a question of how long, when or how much is never answered by a bare yes or no.
   node tests/answers.test.mjs */
import fs from "node:fs";
import {asked, assumes} from "../docs/js/procsearch.js";
const {qa} = JSON.parse(fs.readFileSync(new URL("../docs/data/proc.json", import.meta.url), "utf8")), bad = [];
for (const x of qa) for (const w of x.alts || []) if (/^(?:כן|לא)[,.]/.test(x.s) && asked(w).some((v, i) => v && !asked(x.q)[i])) bad.push(`${w} → ${x.s.slice(0, 60)}`);
const seen = new Map(); for (const x of qa) for (const w of [x.q, ...(x.alts || [])]) { if (seen.has(w) && seen.get(w) !== x.q) bad.push(`one wording, two answers: ${w}`); seen.set(w, x.q); }
if (assumes("אפשר לרשום הערה לזכות מלווה פרטי?", {q: "הבנק מבקש לרשום הערה. מה מגישים?"})[0] !== "בנק") bad.push("the bank is not pointed at");
if (assumes("אח שלי מת, איך רושמים?", {q: "המוכר נפטר. איך רושמים?"}).length) bad.push("pointed at a fact the visitor did mention");
console.log(bad.length ? bad.join("\n") : `answers: ok, ${seen.size} wordings`);
if (bad.length) process.exit(1);
