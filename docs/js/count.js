/* How much the site is used: numbers only. No cookies, no identifier, and never the words of a question or the name of a document.
   The browser remembers only the day of the last visit, to tell a first visit from a return. */
const TO = "https://tabu-counter.ai-storytelling.workers.dev/n";
const live = location.hostname === "arielnevo.github.io" && !navigator.webdriver && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== "1";
const IDLE = 60e3;                  // a page left open without a touch is not time on the site
let e = {}, sec = 0, at = 0, touched = 0, begun = false, timer = 0;

export function count(k, n = 1) { if (live) { e[k] = (e[k] || 0) + n; if (begun) { clearTimeout(timer); timer = setTimeout(send, 20e3); } } }
function tick() { const now = Date.now(); if (at && !document.hidden) sec += Math.max(0, Math.min(now, touched + IDLE) - at) / 1000; at = now; }
function send() {
  tick(); if (!begun || (!Object.keys(e).length && sec < 1)) return;
  const s = Math.round(sec), body = JSON.stringify({e, s, r: e.visit ? from() : ""}); e = {}; sec = 0;
  try { navigator.sendBeacon(TO, body); } catch { /* counting must never disturb the visit */ }
}
function from() { try { const h = document.referrer ? new URL(document.referrer).hostname : ""; return h === location.hostname ? "" : h; } catch { return ""; } }
function visit() {
  if (begun || document.hidden) return; begun = true;
  const today = new Date().toLocaleDateString("en-CA", {timeZone: "Asia/Jerusalem"}); let last = null;
  try { last = localStorage.getItem("tabu-day"); localStorage.setItem("tabu-day", today); } catch { /* private window */ }
  count("visit"); count(innerWidth < 800 ? "phone" : "computer");
  if (!last) count("device_new"); if (last?.slice(0, 7) !== today.slice(0, 7)) count("device_month"); if (last !== today) count("visitors");
}
if (live) {
  at = touched = Date.now();
  for (const x of ["pointerdown", "keydown", "scroll", "pointermove"]) addEventListener(x, () => { tick(); touched = Date.now(); }, {passive: true, capture: true});
  document.addEventListener("visibilitychange", () => { if (document.hidden) { at = at || Date.now(); const h = Date.now(); sec += Math.max(0, Math.min(h, touched + IDLE) - at) / 1000; at = 0; send(); } else { at = touched = Date.now(); setTimeout(visit, 2000); } });
  addEventListener("pagehide", send);
  setTimeout(visit, 2000);          // a page that closes at once was not a visit
}
