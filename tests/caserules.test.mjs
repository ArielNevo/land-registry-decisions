/* The file check: what it reads in a question, and what it must never do.   node tests/caserules.test.mjs */
import fs from "node:fs";
import {CaseRules, readCase} from "../docs/js/caserules.js";
const read = f => JSON.parse(fs.readFileSync(new URL("../" + f, import.meta.url), "utf8"));
let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", t); };
const has = (q, ...marks) => { const r = readCase(q), all = [...r.op, ...r.case]; ok(marks.every(m => m[0] === "!" ? !all.includes(m.slice(1)) : all.includes(m)), q + " → " + all.join(", ")); };
has("המוכר מת אחרי שחתם", "מכר והעברת בעלות", "המעביר נפטר");
has("יש לי שטר שעורך הדין אימת לפני כמעט שנתיים", "שטר שאומת מזמן", "!המעביר נפטר");            // the letters of "dead" inside another word
has("חברה זרה קונה דירה", "תאגיד זר", "!אזרח או תושב חוץ");
has("שכן בנה חדר על הגג", "הרחבה או בנייה נוספת", "!בין קרובי משפחה");                             // "built", not "her son"
has("הדירה נמכרת ורשום עיקול", "רשום עיקול");                                                          // a final letter
has("לפי פסק הדין הוא מעביר לה את חצי הדירה", "מכר והעברת בעלות", "פסק דין או צו");
has("יש צו ירושה ואחד היורשים בן 12", "צו ירושה", "יורשים", "קטין או חסוי", "!פסק דין או צו");
has("בן 40 קונה דירה", "!קטין או חסוי");
has("העירייה הפקיעה חלק מחלקה", "הפקעה ומקרקעי ציבור");
has("מה שעות הפתיחה של הלשכה", "!מכר והעברת בעלות");
const R = read("docs/data/rules.json"), units = new Map(fs.readFileSync(new URL("../data/proc/units.jsonl", import.meta.url), "utf8").trim().split("\n").map(l => JSON.parse(l)).map(u => [u.id, u]));
ok(R.rules.length > 1500, R.rules.length + " rules");
ok(R.rules.every(r => r[6].length && r[6].every(([u]) => units.has(u))), "every rule cites a section that exists");
ok(R.rules.every(r => r[6].some(([u]) => units.get(u).status !== "cancelled")), "no rule rests on cancelled sections alone");
const K = new CaseRules(R), out = await K.compose("המוכרת נפטרה, הקונה חברה זרה ורשום עיקול. מה בודקים וכמה אגרה?");
const shown = out.groups.flatMap(g => g.rules.map(x => x.r));
ok(shown.length >= 10 && shown.length <= 28, shown.length + " rules shown for a file with three problems");
ok(shown.every(r => r.case.every(c => out.case.includes(c))), "no rule is shown as applying when one of its circumstances is missing");
ok(shown.some(r => /אגר[הת]/.test(r.t)), "a question about the fee brings a rule about the fee");
const less = await K.compose("המוכרת נפטרה", null, {op: ["מכר והעברת בעלות"], case: []});
ok(less.groups.flatMap(g => g.rules).every(x => !x.r.case.length), "removing every circumstance leaves only rules without one");
console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
