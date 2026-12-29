/* Counts how the site is used, in daily totals only.
   What arrives: names of actions and how many times each happened, seconds on the site, phone or computer, and the site the visitor came from.
   What never arrives: the questions, the documents that were opened, or anything about the person.
   No address, no code and no key of a visitor is stored: the visitor's own browser knows if it was already here today or this month.
   There is no way to read the totals from the web: see report.mjs. */
const ORIGIN = "https://arielnevo.github.io";
const KEYS = new Set(["visit", "visitors", "device_new", "device_month", "phone", "computer", "search", "search_exact", "search_none", "answer", "path", "proc", "doc", "source", "map", "report", "export", "save", "share",
  ...["search", "map", "procedures", "insights", "topics", "authority", "about", "quality", "paths"].map(v => "view_" + v)]);
/* where a visitor came from: one of these, or "other". The address itself is not kept. */
const FROM = [["google", /(^|\.)google\./], ["gov.il", /(^|\.)gov\.il$/], ["linkedin", /(^|\.)(linkedin\.com|lnkd\.in)$/], ["facebook", /(^|\.)(facebook\.com|fb\.me)$/], ["x", /^(t\.co|x\.com|twitter\.com)$/], ["whatsapp", /(^|\.)(whatsapp\.com|wa\.me)$/],
  ["bing", /(^|\.)bing\.com$/], ["ai", /(^|\.)(chatgpt\.com|openai\.com|claude\.ai|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/], ["github", /(^|\.)github\.(com|io)$/]].reverse();
const source = h => !h ? "direct" : FROM.find(([, re]) => re.test(h))?.[0] || "other";
const day = (d = new Date()) => d.toLocaleDateString("en-CA", {timeZone: "Asia/Jerusalem"});
const clamp = (n, max) => Math.max(0, Math.min(max, Math.floor(Number(n) || 0)));

/** the totals of one message, after checking every name and number; null when nothing in it is known */
export function read(text) {
  if (text.length > 1500) return null;
  let m; try { m = JSON.parse(text); } catch { return null; }
  if (!m || typeof m !== "object") return null;
  const out = {};
  for (const [k, n] of Object.entries(m.e && typeof m.e === "object" ? m.e : {}).slice(0, 20)) if (KEYS.has(k) && clamp(n, 200)) out[k] = clamp(n, k === "visit" || /^visitors|^device|^phone|^computer/.test(k) ? 1 : 200);
  if (clamp(m.s, 1800)) out.seconds = clamp(m.s, 1800);
  if (out.visit) out["from_" + source(String(m.r || "").toLowerCase().slice(0, 100))] = 1;
  return Object.keys(out).length ? out : null;
}

/** one home or office line: a whole IPv6 network counts as one address. Used only to stop floods, and never stored */
export const line = ip => ip.includes(":") ? ip.split("::")[0].split(":").slice(0, 4).join(":") : ip || "x";

export default {
  async fetch(req, env) {
    const done = status => new Response(null, {status, headers: {"access-control-allow-origin": ORIGIN, "cache-control": "no-store"}});
    if (req.method !== "POST" || new URL(req.url).pathname !== "/n") return done(404);
    if (req.headers.get("origin") !== ORIGIN) return done(403);
    if (env.LIMIT && !(await env.LIMIT.limit({key: line(req.headers.get("cf-connecting-ip") || "")})).success) return done(429);
    if (!(Number(req.headers.get("content-length")) <= 2000 && req.headers.get("content-length"))) return done(400);
    const t = read(await req.text()); if (!t) return done(400);
    const d = day(), add = env.DB.prepare("INSERT INTO totals (day, k, n) VALUES (?, ?, ?) ON CONFLICT (day, k) DO UPDATE SET n = n + excluded.n");
    await env.DB.batch(Object.entries(t).map(([k, n]) => add.bind(d, k, n)));
    return done(204);
  },
};
