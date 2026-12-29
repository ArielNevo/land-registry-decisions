// the counter: only known names and sane numbers are kept, and nothing about the question or the person can pass
import assert from "node:assert/strict"; import worker, {read, line} from "../counter/worker.js"; import fs from "node:fs";
assert.deepEqual(read(JSON.stringify({e: {visit: 5, phone: 1, search: 3}, s: 75, r: "www.google.co.il"})), {visit: 1, phone: 1, search: 3, seconds: 75, from_google: 1});
assert.deepEqual(read(JSON.stringify({e: {visit: 1}, r: "secret.example.com"})), {visit: 1, from_other: 1}); assert.deepEqual(read(JSON.stringify({e: {visit: 1}})), {visit: 1, from_direct: 1});
for (const [h, k] of [["www.gov.il", "gov.il"], ["evil-gov.il.example", "other"], ["gemini.google.com", "ai"], ["chatgpt.com", "ai"], ["lnkd.in", "linkedin"]]) assert.ok(read(JSON.stringify({e: {visit: 1}, r: h}))["from_" + k], h);
assert.equal(read(JSON.stringify({e: {"נזילה": 1, q: 4, __proto__: 3, constructor: 2}, q: "מה השם שלי"})), null); assert.equal(read("x"), null); assert.equal(read("null"), null); assert.equal(read("[]"), null); assert.equal(read('{"e":"visit"}'), null); assert.equal(read("9".repeat(2000)), null);
assert.deepEqual(read('{"e":{"search":1e9},"s":1e9}'), {search: 200, seconds: 1800}); assert.equal(read('{"e":{"search":-4},"s":-1}'), null); assert.equal(read('{"e":{"search":"NaN"}}'), null);
// every name the site sends is known to the worker, and every count() call sends a fixed name only
const js = fs.readdirSync("docs/js").map(f => [f, fs.readFileSync("docs/js/" + f, "utf8")]), known = fs.readFileSync("counter/worker.js", "utf8").match(/KEYS = new Set\(([\s\S]*?)\);/)[1];
let n = 0; for (const [f, s] of js) if (f === "count.js" || /import \{count\}/.test(s)) for (const m of s.matchAll(/(?<![\w.$])(?:count|tally)\(([^)]*)\)/g)) { if (/^k, n = 1$/.test(m[1])) continue; const a = m[1]; assert.ok(/^"[a-z_]+"$/.test(a) || a === '"view_" + v' || a === "s.count" || a.startsWith("innerWidth < 800"), `${f}: ${a}`); if (/^"/.test(a) && !a.includes("+")) { assert.ok(known.includes(a), a); n++; } }
// what is stored: totals by day and name only; long, foreign and undeclared messages are refused; one network is one line for the flood limit
const run = []; const env = {LIMIT: {limit: async ({key}) => { run.push(key); return {success: true}; }}, DB: {prepare: sql => ({bind: (...a) => ({sql, a})}), batch: async l => { run.push(...l); }}};
const post = (body, h = {}) => worker.fetch(new Request("https://x/n", {method: "POST", body, headers: {origin: "https://arielnevo.github.io", "content-length": String(body.length), "cf-connecting-ip": "2001:db8:1:2:3:4:5:6", "user-agent": "secret-agent", ...h}}), env);
assert.equal((await post('{"e":{"visit":1,"visitors":9},"r":"www.google.com"}')).status, 204); assert.equal(run[0], "2001:db8:1:2"); assert.equal(line("10.1.2.3"), "10.1.2.3");
assert.deepEqual(run.slice(1).map(x => x.a.slice(1)), [["visit", 1], ["visitors", 1], ["from_google", 1]]); assert.ok(!/2001|secret/.test(JSON.stringify(run.slice(1))));
assert.equal((await post('{"e":{"visit":1}}', {origin: "https://evil.example"})).status, 403); assert.equal((await post('{"e":{"visit":1}}', {"content-length": "50000000"})).status, 400); assert.equal((await post('{"e":{"visit":1}}', {"content-length": ""})).status, 400);
assert.equal((await worker.fetch(new Request("https://x/n"), env)).status, 404); assert.equal(fs.readFileSync("counter/schema.sql", "utf8").match(/CREATE TABLE/g).length, 1);
console.log("counter: ok,", n, "fixed names");
