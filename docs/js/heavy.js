/* The large files of the search (language model, index, vectors): kept in the browser by their content, so a new release
   downloads again only what really changed. GitHub Pages alone would send all of them again after every release.
   The store is shared by all the sites on this host, so only this site's own entries are ever touched. */
import {HASH} from "./hashes.js?v=12";
const STORE = "tabu-files", ROOT = new URL("../", import.meta.url).href;
const open = async () => { try { return await caches.open(STORE); } catch { return null; } };          // a private window may refuse

/** f: a path under docs/ that is listed in hashes.js. onProgress(loaded) while it comes from the network */
export async function heavy(f, onProgress = null) {
  if (!HASH[f]) throw new Error("not a listed file: " + f);
  const url = `${ROOT}${f}?h=${HASH[f]}`, box = await open(), kept = await box?.match(url).catch(() => null);
  if (kept) { const b = await kept.arrayBuffer(); if (await same(f, b)) return b; await box.delete(url).catch(() => {}); }
  let b = await take(f, url, onProgress);
  if (!await same(f, b)) { b = await take(f, url, onProgress, "reload"); if (!await same(f, b)) throw new Error(f + ": not the file of this release"); }
  if (box) keep(box, f, url, b.slice(0));
  return b;
}
/** the bytes are the ones hashes.js was written for: an old copy on the way, or a changed one in the store, is never used */
async function same(f, b) {
  if (!globalThis.crypto?.subtle) return true;                                                          // only on an address without https
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map(x => x.toString(16).padStart(2, "0")).join("").startsWith(HASH[f]);
}
async function take(f, url, onProgress, cache = "default") {
  const r = await fetch(url, {cache}); if (!r.ok) throw new Error(f + " " + r.status);
  if (onProgress && r.body) {
    const parts = [], rd = r.body.getReader(); let n = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); onProgress(n += value.length); }
    return new Blob(parts).arrayBuffer();
  }
  return r.arrayBuffer();
}
async function keep(box, f, url, b) {
  try {
    await box.put(url, new Response(b));
    for (const k of await box.keys()) if (k.url.startsWith(`${ROOT}${f}?h=`) && k.url !== url) await box.delete(k);
  } catch { /* no room: the file is simply fetched next time */ }
}
/** earlier releases kept the model under its bare address, where a new model could never replace it */
export async function forgetOld() {
  try { if (!(await caches.has("transformers-cache"))) return; const c = await caches.open("transformers-cache"); for (const k of await c.keys()) if (k.url.startsWith(ROOT)) await c.delete(k); } catch { /* nothing to forget */ }
}
