// the large files kept in the browser: only the bytes of this release are used or stored, and other sites' entries are never touched
import assert from "node:assert/strict"; import fs from "node:fs"; import {HASH} from "../docs/js/hashes.js";
const f = "data/passages.scale.f32", good = fs.readFileSync("docs/" + f), old = Buffer.from("an older file"), M = new Map(), seen = [];
const box = {match: async u => M.has(u) ? new Response(M.get(u)) : undefined, put: async (u, r) => { M.set(u, Buffer.from(await r.arrayBuffer())); }, delete: async u => M.delete(u.url || u), keys: async () => [...M.keys()].map(url => ({url}))};
let net = []; globalThis.caches = {open: async () => box, has: async () => false};
globalThis.fetch = async (u, o) => { seen.push(o?.cache); return new Response(net.length > 1 ? net.shift() : net[0]); };
const {heavy} = await import("../docs/js/heavy.js"), root = new URL("../docs/", import.meta.url).href, url = `${root}${f}?h=${HASH[f]}`, rest = () => new Promise(r => setTimeout(r, 20));
const is = (b, x) => Buffer.compare(Buffer.from(b), x) === 0;
M.set(`${root}${f}?h=older`, old); M.set("https://arielnevo.github.io/another-site/" + f + "?h=1", old);
net = [good]; assert.ok(is(await heavy(f), good)); await rest(); assert.ok(is(M.get(url), good)); assert.ok(!M.has(`${root}${f}?h=older`)); assert.equal(M.size, 2);
seen.length = 0; assert.ok(is(await heavy(f), good)); assert.equal(seen.length, 0, "the second visit needs no download");
M.set(url, old); assert.ok(is(await heavy(f), good), "a changed copy in the store is replaced"); await rest(); assert.ok(is(M.get(url), good));
M.delete(url); net = [old, good]; seen.length = 0; assert.ok(is(await heavy(f, () => {}), good), "an old copy on the way is asked for again"); assert.deepEqual(seen, ["default", "reload"]);
await rest(); M.delete(url); net = [old]; await assert.rejects(heavy(f)); await rest(); assert.ok(!M.has(url), "wrong bytes are never stored"); await assert.rejects(heavy("data/other.bin"));
console.log("heavy: ok");
