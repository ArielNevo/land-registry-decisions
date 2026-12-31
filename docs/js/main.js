/* שאלו את הטאבו · UI. Search runs in the browser: BM25 over a prebuilt index (engine.js) + a small local semantic model (semantic.js).
   Loading: the page opens with light metadata only. The word index loads on the first sign of a search, the phrase
   positions only for a phrase, the language model only for a smart search, and each text only when it is shown. */
import {Engine, tokenize, hlRegex, reEsc, normalize} from "./engine.js?v=12";
import {Semantic, sentences} from "./semantic.js?v=12";
import {PERSPECTIVES, draw, OUT_COLOR, OUTCOMES} from "./charts.js?v=12";
import {renderOfficial} from "./official.js?v=12";
import {initProcedures, showProcedures, procState, similar} from "./procedures.js?v=12";
import {parseParcel} from "./parcel.js?v=12";
import {createPaths, match} from "./paths.js?v=12";
import {stance} from "./stance.js?v=12";
import {count} from "./count.js?v=12";
import {heavy} from "./heavy.js?v=12";
import {candidates, fuse, order, LEX, NEAR} from "./rank.js?v=12";
const REL = "v=12";   // bump on each release (also in index.html, semantic.js and the import URLs)

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[c]));
const nf = n => Number(n || 0).toLocaleString("he-IL");
const PAGE = 20;
const PALETTE = ["#0e6b63", "#c5773f", "#2b6cb0", "#b0386f", "#6d5bd0", "#a5711a", "#1a86a0", "#b5452f", "#5c8a1e", "#7d4f83",
  "#d9578f", "#3b5bdb", "#7f7f2a", "#9b59b6", "#13866f", "#c2560b", "#4c6b8a", "#8e5b3e", "#577590", "#a03b3b", "#3d7a4a", "#7a5cbd", "#b07d12", "#2f8f9d"];
const color = t => t === undefined ? "#9097ab" : PALETTE[t % PALETTE.length];
const SRC = {
  verdicts: {label: "פסקי דין והחלטות", short: "פסקי דין", one: "פסק דין", sub: "של המפקחים על רישום מקרקעין", icon: "gavel"},
  appeals: {label: "החלטות בעררים", short: "עררים", one: "החלטה בערר", sub: "לפי סעיף 121 לחוק המקרקעין", icon: "scale"},
  procedures: {label: "נהלי רישום והסדר", short: "נהלים", one: "נוהל", sub: "קובץ הנהלים, נוהל אחר נוהל", icon: "list"},
  laws: {label: "חוקים ותקנות", short: "חוקים", one: "חקיקה", sub: "סעיף אחר סעיף", icon: "book"},
  reports: {label: "דוחות פעילות", short: "דוחות", one: "דוח פעילות", sub: "נתוני רישום רשמיים", icon: "chart"},
};
const ICONS = {
  gavel: '<path d="M14 4l6 6M11 7l6 6M12.5 5.5l6 6M13 10l-8.5 8.5M4 21h9"/>', scale: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', book: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11"/>', chart: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>'};
const icon = k => `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
let EXAMPLES = ["מי משלם על תיקון נזילה מהגג המשותף?", "השכן סגר חלק מהחצר המשותפת", "איך מוחקים הערת אזהרה ישנה?", "דייר שלא משלם ועד בית", "התקנת מעלית כשחלק מהדיירים מתנגדים"];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

let D = [], CORE = [], TOPICS = [], STATS = null, G = null, MORE = null, ENG = null;
const byId = new Map();
const SEM = new Semantic();
const emptyF = () => ({src: new Set(), office: new Set(), decider: new Set(), outcome: new Set(), issue: new Set(), topic: new Set(), law: new Set(), city: new Set(), sec: new Set()});
const state = {q: "", mode: "smart", f: emptyF(), y1: null, y2: null, sort: "rel", shown: PAGE, view: "search", persp: "map"};
let last = {list: [], hl: null, sem: new Map(), passages: new Map(), base: []};
let procArgs = {};                  // what the address asks of the procedures tab
let run = 0;                        // each search gets a number; late answers of an older one are dropped

/* ================= helpers ================= */
const outcomeClass = o => o === "התקבלה" ? "o-ok" : o === "נדחתה" ? "o-bad" : o === "התקבלה בחלקה" ? "o-part" : "o-neutral";
const fmtDate = s => s ? s.split("-").reverse().join(".") : "";
const shortLabel = l => (l || "").split(" – ")[0];
const docs = n => n === 1 ? "מסמך אחד" : nf(n) + " מסמכים";
const json = f => fetch(`data/${f}?${REL}`).then(r => { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); });
function highlight(text, re) {
  const src = String(text ?? "");
  if (!re) return esc(src);
  let out = "", lastI = 0;
  for (const m of src.matchAll(re)) { out += esc(src.slice(lastI, m.index)) + "<mark>" + esc(m[0]) + "</mark>"; lastI = m.index + m[0].length; }
  return out + esc(src.slice(lastI));
}
function toast(msg, ms = 2400) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
const copy = (text, msg) => navigator.clipboard.writeText(text).then(() => toast(msg), () => toast("ההעתקה לא הצליחה"));

/* ================= data on demand ================= */
const texts = new Map();
function getText(id) {
  if (!texts.has(id)) texts.set(id, fetch(`data/t/${encodeURIComponent(id)}.txt?${REL}`).then(r => r.ok ? r.text() : "").catch(() => { texts.delete(id); return ""; }));
  return texts.get(id);
}
let idxP = null, posP = null, moreP = null;
const buf = f => heavy("data/" + f);
const ensureIndex = () => idxP ??= buf("index.bin").then(b => ENG.open(b)).catch(e => { idxP = null; throw e; });
const ensurePositions = () => posP ??= buf("pos.bin").then(b => ENG.openPositions(b)).catch(e => { posP = null; throw e; });
let placesP = null, linesP = null, LINES = null, MAP = null;
const ensurePlaces = () => placesP ??= json("map.json").catch(e => { placesP = null; throw e; });          // where each ruling happened
const ensureLines = () => linesP ??= json("appeal-lines.json").then(x => LINES = x).catch(() => { linesP = null; });   // two quotes from each appeal
const ensureMore = () => moreP ??= json("more.json").then(m => MORE = m).catch(e => { moreP = null; throw e; });
const saveData = () => navigator.connection?.saveData === true;

async function ensureModel() {
  const ms = $("#model-state"), bar = $(".bar-mini", ms);
  if (SEM.state === "ready") return;
  ms.className = "model-state loading"; $("span", ms).textContent = "מודל השפה נטען…"; bar.hidden = false;
  await SEM.load(p => { $("i", bar).style.width = Math.round(p * 100) + "%"; });
  bar.hidden = true;
  if (SEM.state === "ready") { ms.className = "model-state ready"; $("span", ms).textContent = "מודל השפה פעיל בדפדפן"; }
  else { ms.className = "model-state"; $("span", ms).textContent = "המודל לא נטען, החיפוש לפי מילים"; }
}

/* ================= facets ================= */
const ruling = d => d.src === "verdicts" || d.src === "appeals";
const FACETS = {
  src: {get: d => [d.src], label: v => SRC[v]?.label || v},
  office: {get: d => d.office ? [d.office] : []},
  outcome: {get: d => d.src === "verdicts" || d.outcome ? [d.outcome || "לא זוהה"] : []},
  issue: {get: d => d.issues},
  topic: {get: d => d.topic === undefined ? [] : [String(d.topic)], label: v => shortLabel(TOPICS[+v]?.label) || v},
  decider: {get: d => d.decider ? [d.decider] : []},
  city: {get: d => d.city ? [d.city] : []},
  law: {get: d => d.laws},
  sec: {hidden: true, get: d => d.sec.map(i => D[i].id), label: v => "מצטט: " + (byId.get(v)?.title || v)},
};
const passFacets = (doc, except) => Object.entries(FACETS).every(([k, fc]) => k === except || !state.f[k].size || fc.get(doc).some(v => state.f[k].has(v)));
const passYears = doc => !((state.y1 && (!doc.year || doc.year < state.y1)) || (state.y2 && (!doc.year || doc.year > state.y2)));
const nFilters = () => Object.values(state.f).reduce((s, x) => s + x.size, 0) + (state.y1 || state.y2 ? 1 : 0);
const clearFilters = () => { state.f = emptyF(); state.y1 = state.y2 = null; syncYears(); };
const syncYears = () => { $("#y-from").value = state.y1 || ""; $("#y-to").value = state.y2 || ""; };

/** how many documents each value of a facet would leave. In a search by meaning every choice has its own closest
    documents (see scope), so the count follows the same rule and equals what the visitor gets after choosing it. */
function facetCounts(get, fits) {
  const seen = new Map(), put = (d, v) => { let x = seen.get(v); if (!x) seen.set(v, x = new Set()); x.add(d); };
  const pool = ds => { for (const d of ds) if (fits(D[d])) for (const v of get(D[d])) put(d, v); };
  if (!raw.smart) pool(raw.scores.keys());
  else {
    pool(raw.strict.keys());
    for (const [ds, most] of [[raw.lex, LEX], [raw.sem.map(x => x.d), NEAR]]) {
      const n = new Map();
      for (const d of ds) if (fits(D[d])) for (const v of get(D[d])) { const c = n.get(v) || 0; if (c < most) { n.set(v, c + 1); put(d, v); } }
    }
  }
  return new Map([...seen].map(([v, x]) => [v, x.size]));
}
const srcCounts = () => facetCounts(FACETS.src.get, d => passYears(d) && passFacets(d, "src"));
const TOTALS = {};
/** fresh: build the lists, the most common first. Later changes only update the numbers, so nothing moves under the finger. */
function renderFacets(fresh = false) {
  $("#fcount").hidden = !nFilters(); $("#fcount").textContent = nFilters();
  if ($("#drawer").hidden || !raw) return;
  $("#facet-note").hidden = !raw.smart;
  for (const [k, fc] of Object.entries(FACETS)) {
    if (fc.hidden) continue;
    const counts = facetCounts(fc.get, d => passYears(d) && passFacets(d, k)), box = $("#f-" + k);
    if (fresh) {
      const all = TOTALS[k] ??= D.reduce((m, doc) => { fc.get(doc).forEach(v => m.set(v, (m.get(v) || 0) + 1)); return m; }, new Map());
      const vals = [...all.keys()].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0) || all.get(b) - all.get(a));
      box.innerHTML = vals.map(v => `<label><input type="checkbox" data-f="${k}" value="${esc(v)}"><span>${esc(fc.label ? fc.label(v) : v)}</span><span class="n"></span></label>`).join("");
    }
    for (const l of box.children) {
      const el = l.firstElementChild, n = counts.get(el.value) || 0, on = state.f[k].has(el.value), t = nf(n);
      el.checked = on; l.className = n || on ? "" : "zero"; if (l.lastElementChild.textContent !== t) l.lastElementChild.textContent = t;
    }
  }
  const years = STATS.by_year.map(([y]) => y), y0 = Math.min(...years), y9 = Math.max(...years), cnt = facetCounts(d => d.year ? [d.year] : [], d => passFacets(d)), mx = Math.max(1, ...cnt.values());
  if (fresh) {
    $("#year-hist").innerHTML = Array.from({length: y9 - y0 + 1}, (_, i) => `<button type="button" data-y="${y0 + i}"></button>`).join("");
    $("#hist-axis").innerHTML = `<span>${y0}</span><span>${Math.round((y0 + y9) / 2)}</span><span>${y9}</span>`;
  }
  for (const b of $("#year-hist").children) {
    const y = +b.dataset.y, n = cnt.get(y) || 0;
    b.className = (!state.y1 || y >= state.y1) && (!state.y2 || y <= state.y2) ? "in" : ""; b.style.height = Math.max(3, 70 * n / mx) + "px"; b.title = `${y}: ${n}`; b.setAttribute("aria-label", `${y}: ${docs(n)}`);
  }
  $("#show-results").textContent = `הצגת ${docs(last.list.length)}`;
}
function openDrawer(on) {
  $("#drawer").hidden = !on;
  $$("header.top, #subbar, #main, body > footer").forEach(x => { x.inert = on; });     // the page behind an open panel is out of reach
  if (on) { renderFacets(true); $("#drawer .panel").focus(); } else { $("#open-filters").focus({preventScroll: true}); if (openDrawer.stale) { openDrawer.stale = false; show(); } }
}

/* ================= search ================= */
const exactSyntax = q => /(^|[\s(])["=]\S|[*#]|(^|\s)(-\S|NOT\s|OR\s|או\s)|\||(כותרת|title|תקציר):/.test(q);
const opts = () => ({prefix: $("#opt-prefix").checked, suffix: $("#opt-suffix").checked, derive: $("#opt-derive").checked, substring: $("#opt-substring").checked,
  fuzzy: $("#opt-fuzzy").checked, field: $("#opt-field").value});
const caseKey = s => String(s || "").replace(/[^\d]+/g, "/").replace(/^\/|\/$/g, "").split("/").map(x => x.replace(/^0+/, "")).join("/");

/** "7/78/2026", "תיק 3/161/2024", "גוש 6536 חלקה 144" are look-ups, not questions */
function lookup(q) {
  const m = q.match(/^(?:תיק(?: מס(?:'|׳|פר)?)?\s*)?(\d{1,4}(?:[\/-]\d{1,5}){1,2})$/);
  if (!m) return null;
  const k = caseKey(m[1]), hit = D.map((d, i) => [d, i]).filter(([d]) => ruling(d) && (caseKey(d.case) === k || caseKey(d.case).startsWith(k + "/")));
  return hit.length ? hit.map(x => x[1]) : null;
}

let raw = null;                     // the last question with all its candidates, before any filter

async function search({keepPage = false, calm = false} = {}) {
  const me = ++run, q = $("#q").value.trim().slice(0, 1000);
  $("#better")?.remove(); if (q !== state.q) touched = "";
  if (q && q !== search.counted) { search.counted = q; count("search"); if (state.mode === "exact") count("search_exact"); }
  state.q = q; state.sort = $("#opt-sort").value;
  asked();
  if (!keepPage) state.shown = PAGE;
  const m = q.match(/^#(\S+)$/);
  if (m && byId.has(m[1])) { openDoc(m[1]); return; }
  const key = JSON.stringify([q, state.mode, opts(), $("#opt-syn").checked, SEM.state]);
  if (raw?.key !== key) {
    const [x] = await Promise.all([ask(q, me), match(q) && PATHS.load().catch(() => {})]); if (!x || me !== run) return;
    raw = {...x, key: JSON.stringify([q, state.mode, opts(), $("#opt-syn").checked, SEM.state])};
  }
  await show({calm, me});
}
/** with a question or a filter, the answer stands right under the box */
const asked = () => document.body.classList.toggle("asked", !!state.q || !!nFilters());
/** a filter was changed: choose again among the same candidates. Several quick taps are answered once. */
let tapT = 0;
function refilter() {
  state.shown = PAGE;
  clearTimeout(tapT); tapT = setTimeout(() => { if (raw && raw.q === $("#q").value.trim()) show({calm: true, me: ++run}); else search({calm: true}); }, 0);
}

/** "גוש 6536 חלקה 144", "6536/144": the rulings about that parcel first, then every document that mentions the numbers */
function inParcel(q) {
  const x = parseParcel(q); if (!x) return null;
  return (async () => {
    const P = await ensurePlaces().catch(() => null); if (!P) return null;
    const own = Object.entries(P.pts).filter(([, p]) => p[3] === x.g && (!x.h || p[4] === x.h)).map(([id]) => D.indexOf(byId.get(id))).filter(i => i >= 0);
    if (x.bare && !own.length) return null;                              // numbers alone that are no known parcel: an ordinary search
    await ensureIndex();
    const name = `גוש ${x.g}${x.h ? ` חלקה ${x.h}` : ""}`, more = ENG.run(x.h ? `גוש =${x.g} חלקה =${x.h}` : `גוש =${x.g}`, {...opts(), substring: false}), scores = new Map();
    for (const [d, sc] of more.scores) scores.set(d, sc / 1000);
    own.forEach(d => scores.set(d, 100));
    const other = scores.size - own.length, block = x.h ? Object.values(P.pts).filter(p => p[3] === x.g).length : 0;
    const notice = (own.length ? `<b>${own.length === 1 ? "פסק דין אחד" : nf(own.length) + " פסקי דין"}</b> ${x.h ? "בעניין החלקה הזאת" : "בעניין חלקות בגוש הזה"}.${other > 0 ? ` עוד ${other === 1 ? "מסמך אחד שבו מופיעים" : nf(other) + " מסמכים שבהם מופיעים"} המספרים האלה.` : ""} <button class="link" data-onmap="${esc(x.h ? x.g + "/" + x.h : x.g)}">הצגה על המפה</button>`
      : `לא מצאנו פסק דין בעניין ${name}.${other > 0 ? " המספרים מופיעים במסמכים שלמטה." : ""}`) + (x.h && block > own.length ? ` <button class="link" data-q="גוש ${x.g}">כל פסקי הדין בגוש ${x.g} (${nf(block)})</button>` : "");
    return {...x, notice, scores, hl: more.hl};
  })();
}
/** the language model arrived while the visitor already reads the list by words: nothing moves under their eyes, the better list is offered */
let touched = "";
const reading = () => state.view === "search" && (touched === state.q || !$("#drawer").hidden || $("#doc").open || $("#list").getBoundingClientRect().top < innerHeight * .35);
function offerBetter() {
  $("#better")?.remove();
  const b = document.createElement("div"); b.id = "better"; b.setAttribute("role", "status");
  b.innerHTML = `<span>מודל השפה מוכן. אפשר לסדר את התוצאות לפי המשמעות.</span><button type="button" data-better="1">להציג</button><button type="button" data-better="0" aria-label="להשאיר את הרשימה כמו שהיא">✕</button>`;
  document.body.append(b);
}
/** all the candidates for a question; null when a newer question has started */
async function ask(q, me) {
  const numbers = /^(?:גוש|חלקה)\s*\d/.test(q), exact = state.mode === "exact" || exactSyntax(q) || numbers, found = q ? lookup(q) : null, parcel = q && !found ? inParcel(q) : null;
  let notice = "";
  if (!q) return {q, exact, empty: true, hl: null, notice, scores: new Map(D.map((_, i) => [i, 0]))};
  if (found) return {q, exact, found: true, hl: null, notice: "נמצא לפי מספר התיק.", scores: new Map(found.map((i, r) => [i, 100 - r]))};
  if (parcel) { const p = await parcel; if (me !== run) return null; if (p) return {q, exact: true, parcel: p, hl: p.hl, notice: p.notice, scores: p.scores}; }
  if (!ENG.ready) { $("#notice").innerHTML = `<div class="notice" role="status">טוען את אינדקס המילים…</div>`; $("#list").innerHTML = '<li class="skeleton" aria-hidden="true"></li>'.repeat(3); }
  try {
    await ensureIndex();
    if (ENG.needsPositions(q)) await ensurePositions();
  } catch (e) {
    console.error(e);
    $("#list").innerHTML = ""; $("#notice").innerHTML = `<div class="notice" role="alert">האינדקס לא נטען. בדקו את החיבור לרשת ונסו שוב.</div>`; return null;
  }
  if (me !== run) return null;
  if (exact) {
    let {scores, hl, empty} = ENG.run(q, opts());
    if (!scores.size && !$("#opt-fuzzy").checked) {
      const r2 = ENG.run(q, {...opts(), fuzzy: true}), w = tokenize(q).find(x => !ENG.has(x)), sugg = w ? ENG.suggest(w) : null;
      if (r2.scores.size) ({scores, hl} = r2);
      if (r2.scores.size || sugg) notice = `לא נמצאו התאמות מדויקות ל"${esc(q)}"` + (r2.scores.size ? ", ולכן מוצגות תוצאות עם סבילות לשגיאות הקלדה." : ".") + (sugg ? ` האם התכוונתם ל<button class="link" data-suggest="${esc(q.replace(w, sugg))}">${esc(q.replace(w, sugg))}</button>?` : "");
    } else if (scores.size < 4) notice = typo(q);
    if (hl?.subDocs) notice += ` ${hl.subDocs === 1 ? "מסמך אחד נוסף מכיל" : nf(hl.subDocs) + " מסמכים נוספים מכילים"} את "${esc(hl.subs.join('", "'))}" כחלק ממילה ארוכה יותר.`;
    return {q, exact, empty, hl, notice, scores};
  }
  if (SEM.state !== "ready" && SEM.state !== "failed") {
    if (saveData() && SEM.state === "idle") notice = `הדפדפן במצב חיסכון בנתונים, ולכן החיפוש הוא לפי מילים. <button class="link" data-loadmodel="1">טעינת מודל השפה (כ־40MB)</button>`;
    else {
      notice = "אלה תוצאות לפי מילים. מודל השפה נטען ברקע (פעם אחת, כ־40MB), והתוצאות יסודרו מחדש לפי משמעות כשיהיה מוכן.";
      if (!search.pending) { search.pending = true; ensureModel().then(() => { search.pending = false; if (state.q && state.mode === "smart") SEM.state === "ready" && reading() ? offerBetter() : search({keepPage: true, calm: true}); }); }
    }
  } else if (SEM.state === "failed") notice = "מודל השפה לא נטען בדפדפן הזה, ולכן החיפוש הוא לפי מילים בלבד.";
  const x = await candidates(ENG, SEM.state === "ready" ? SEM : null, q, {...opts(), syn: $("#opt-syn").checked}); if (me !== run) return null;
  if (!x.lex.length) notice = (typo(q) || "") + " " + notice;
  return {q, exact, smart: true, notice, ...x};
}
/** The documents of the current filter, with their scores. In a search by meaning the filter comes first and the closest
    documents are chosen inside it: choosing "appeals" brings the closest appeals, not the few that made the general list. */
function scope() {
  const fits = d => passYears(D[d]) && passFacets(D[d]);
  if (!raw.smart) return {scores: raw.scores, list: [...raw.scores.keys()].filter(fits), near: new Map(), sem: new Map(), passages: new Map(), exactHits: null};
  const about = PATHS.get(match(raw.q)), it = new Set(about?.issues), from = about?.src || "verdicts";                 // the question tells of a known situation: rulings about it come a little earlier
  return fuse(raw, nFilters() ? fits : null, it.size ? d => D[d].src === from && D[d].issues?.some(i => it.has(i)) : null);
}
/** sort, count and draw the current filter */
async function show({calm = false, me = run} = {}) {
  const {scores, list, near, sem, passages, exactHits} = scope(), q = raw.q;
  const byDate = (a, b) => (D[b].date || "").localeCompare(D[a].date || "") || a - b;
  if (state.sort === "new" || (state.sort === "rel" && raw.empty)) list.sort(byDate);
  else if (state.sort === "old") list.sort((a, b) => (D[a].date || "9").localeCompare(D[b].date || "9") || a - b);
  else order(D, scores, list);
  last = {list, hl: raw.empty ? null : raw.hl, sem, passages, near, exact: raw.exact, q, exactHits, found: !!raw.found, parcel: raw.parcel};
  renderFacets();
  writeHash(); asked();
  if (!$("#drawer").hidden) { openDrawer.stale = true; return; }            // the panel covers the results: they are drawn when it closes
  $("#notice").innerHTML = raw.notice.trim() ? `<div class="notice" role="status">${raw.notice}</div>` : "";
  $("#count").textContent = q || nFilters() ? docs(list.length) : `${docs(D.length)}, מהחדש לישן`;
  renderActive(); renderQuick(); renderSave();
  $("#list").classList.toggle("calm", calm);
  renderList();
  rememberSearch();
  if (q && !list.length) count("search_none");
  if (state.view === "insights") drawPerspective();
  if (state.view === "map") MAP?.update();
  await renderTurn(me);
}
/** offered only for clear typos: the neighbour is far more common, not merely another rare word */
function typo(q) {
  const fix = tokenize(q).map(w => { const s = ENG.suggest(w); return s && ENG.df(s) >= 20 && ENG.df(s) >= 25 * Math.max(1, ENG.dfAll(w)) ? [w, s] : null; }).filter(Boolean);
  if (!fix.length) return "";
  const fixed = fix.reduce((acc, [a, b]) => acc.replace(a, b), q);
  return `נמצאו מעט תוצאות. האם התכוונתם ל<button class="link" data-suggest="${esc(fixed)}">${esc(fixed)}</button>?`;
}

/** the best passage of a document for this search, or its summary */
async function passageOf(d) {
  const doc = D[d], r = last.passages.has(d) ? SEM.range(last.passages.get(d)) : null;
  if (r) { const t = (await getText(doc.id)).slice(...r); if (t) return t; }
  return doc.summary || (await getText(doc.id)).slice(0, 900);
}

/** sentences that may answer: from the passages nearest to the question, and from the document's summary */
async function sentencesOf(d) {
  const doc = D[d], rs = (last.near.get(d) || []).map(p => SEM.range(p)).filter(Boolean);
  const t = rs.length ? await getText(doc.id) : "", out = rs.length ? rs.flatMap(r => sentences(t.slice(...r))) : sentences(await passageOf(d));
  return doc.summary && !doc.summary.endsWith("…") ? out.concat(sentences(doc.summary)) : out;
}
/** how much of the question a sentence covers, 0..1: each word counts by how rare it is, in any of its forms */
function coverage() {
  const terms = (last.hl?.forms || []).filter(f => f.forms.length).map(f => ({set: new Set(f.forms.map(x => x[0])), far: f.far || new Set(), w: Math.log(1 + D.length / Math.max(1, Math.max(...f.forms.map(x => x[1]))))}));
  const all = terms.reduce((a, t) => a + t.w, 0) || 1;
  return s => { const ts = tokenize(s); return terms.reduce((a, t) => a + (ts.some(x => t.set.has(x) && !t.far.has(x)) ? t.w : ts.some(x => t.far.has(x)) ? t.w / 2 : 0), 0) / all; };
}

/* ---- the "assistant" turn: extracted sentences with citations ---- */
/** what is already prepared for this question: the path of the situation, and answered questions from the procedures.
    A prepared answer opens only when the visitor picks its question, because one different fact can turn the answer round. */
const REGISTER = new Set(["heir", "oldnote", "refused", "unreg"]);
async function renderLead(me) {
  const q = state.q, id = match(q), words = tokenize(q).length;
  if (last.found || last.exact || last.parcel || nFilters() || words < 2) return;
  const parts = ["", ""], draw = () => { const b = $("#lead"); if (b && me === run) b.innerHTML = parts.join(""); };
  const near = async l => { if (SEM.state !== "ready") { const T = new Set(tokenize(q)); return l.map((t, i) => [tokenize(t).filter(w => T.has(w)).length, -i]).sort((a, b) => b[0] - a[0] || b[1] - a[1]).map(x => -x[1]); }
    const v = await SEM.one(q, "query: "), s = []; for (const t of l) { const u = await SEM.one(t, "passage: "); s.push(u.reduce((a, x, j) => a + x * v[j], 0)); } return s.map((x, i) => i).sort((a, b) => s[b] - s[a]); };
  if (id) { try { await PATHS.load(); parts[0] = await PATHS.brief(id, near, q); draw(); } catch (e) { console.warn(e); } }
  if (words < 3 && !REGISTER.has(id)) return;
  if (!REGISTER.has(id) && !(!id && last.list.slice(0, 8).some(d => D[d].src === "procedures"))) return;      // a dispute between neighbours has its rulings; the procedures say nothing about it
  const r = await similar(q, SEM.state === "ready" ? a => Promise.all(a.map(t => SEM.one(t, "query: "))) : null).catch(e => { console.warn(e); return null; });
  if (!r?.length) return;
  parts[1] = `<section class="ready" aria-label="תשובות מוכנות מהנהלים"><h3>${r[0].own ? "התשובה לפי הנהלים" : "יש תשובה מוכנה לשאלות האלה"}</h3>${r[0].own ? "" : `<p class="small muted">פותחים את השאלה שמתארת בדיוק את המקרה שלכם. פרט אחד שונה יכול להפוך את התשובה.</p>`}
    ${r.map(x => `<details${x.own ? " open" : ""}><summary>${esc(x.q)}</summary><p>${esc(x.s)}</p><button type="button" class="link" data-pask="${esc(x.q)}">התשובה המלאה, עם הציטוטים</button></details>`).join("")}<p class="extract-note">מודל שפה ניסח את התשובות מראש לפי הנהלים, ועובדי הרשות לא בדקו אותן.</p></section>`;
  draw();
}
async function renderTurn(me) {
  const box = $("#turn");
  if (!state.q) { box.innerHTML = ""; return; }
  const {list} = last, re = hlRegex(last.hl), top = last.found ? [] : list.slice(0, 8), q = state.q;
  const head = () => list.length ? `${list.length === 1 ? "נמצא מסמך אחד" : "נמצאו " + nf(list.length) + " מסמכים"}${last.exact || list.length === 1 || last.found ? "." : " רלוונטיים."}` : "לא נמצאו מסמכים מתאימים. נסו ניסוח אחר, או נקו את הסינון.";
  const exactLine = !last.exact && last.exactHits !== null && tokenize(q).length <= 3
    ? `<div class="exact-line">${last.exactHits ? `המילים עצמן מופיעות ב־<b>${nf(last.exactHits)}</b> ${last.exactHits === 1 ? "מסמך" : "מסמכים"}, כולל צורות ונטיות. <button class="link" data-exactonly="1">הצגת המסמכים האלה בלבד</button>` : "המילים עצמן לא מופיעות באף מסמך. התוצאות קרובות במשמעות."}</div>` : "";
  const tag = last.found ? "לפי מספר תיק" : last.exact ? "חיפוש מילים" : SEM.state === "ready" ? "משמעות + מילים" : "חיפוש מילים";
  const shell = body => `<div class="turn"><div class="bubble-user"><div>${esc(q)}</div></div><div class="answer"><div class="answer-head"><span class="orb" aria-hidden="true"></span><b>${head()}</b><span class="tag">${tag}</span></div>${exactLine}<div id="lead"></div><div id="picks">${body}</div>${last.found ? "" : formsLine()}${top.some(d => D[d].src === "procedures") ? `<p class="p-call">שואלים איך לפעול מול הלשכה? <button type="button" class="link" data-view="procedures" data-pgo="1">לתשובה לפי הנהלים</button></p>` : ""}</div></div>`;
  const kept0 = $("#lead")?.dataset.q === q ? $("#lead").innerHTML : "";                     // the same question again (the model arrived, a filter was removed): nothing jumps
  box.innerHTML = shell(top.length ? `<div class="typing" aria-hidden="true"><span></span><span></span><span></span></div>` : "");
  $("#lead").dataset.q = q; if (!nFilters()) $("#lead").innerHTML = kept0;
  renderLead(me);
  if (!top.length) return;
  const srcs = await Promise.all(top.map(sentencesOf)); if (me !== run) return;
  const cov = coverage(), cands = top.flatMap((d, i) => srcs[i].map(s => [s, cov(s)]).filter(([, c]) => last.exact || c >= .12).map(([s, c]) => ({d, s, cov: c - .03 * i})));      // near in meaning is not enough for a quote: it has to speak of what was asked
  // every document keeps its three best sentences by words, and the rest compete for the places left
  const uniq = [...new Map(cands.map(c => [c.s, c])).values()].sort((a, b) => b.cov - a.cov), kept = new Map();
  uniq.forEach(c => { const n = kept.get(c.d) || 0; c.first = n < 3; kept.set(c.d, n + 1); });
  uniq.sort((a, b) => b.first - a.first || b.cov - a.cov).splice(48);
  if (!last.exact && SEM.state === "ready" && uniq.length) {
    const qv = await SEM.one(q, "query: ");
    for (const c of uniq) {
      const v = await SEM.one(c.s, "passage: "); if (me !== run) return;                       // a newer choice does not wait for this one
      let s = 0; for (let j = 0; j < qv.length; j++) s += qv[j] * v[j]; c.score = s + .05 * c.cov - .003 * top.indexOf(c.d) + stance(c.s, D[c.d].src);
    }
  } else {
    const qt = new Set(tokenize(q));
    uniq.forEach(c => { const ts = tokenize(c.s), hit = re ? (c.s.match(re) || []).length : 0; c.score = (ts.filter(t => qt.has(t)).length + Math.min(3, hit)) / Math.sqrt(ts.length + 4) - .01 * top.indexOf(c.d) + 5 * stance(c.s, D[c.d].src); c.hit = hit; });
    if (re) for (let i = uniq.length; i--;) if (!uniq[i].hit) uniq.splice(i, 1);
  }
  uniq.sort((a, b) => b.score - a.score);
  if (!last.exact && match(q) && $("#lead .pa-brief")) for (let i = uniq.length; i--;) if (stance(uniq[i].s, D[uniq[i].d].src) <= 0 || ((REGISTER.has(match(q)) || match(q) === "claim") && D[uniq[i].d].src === "verdicts")) uniq.splice(i, 1);        // the short answer stands above: only what was ruled adds to it, nor do disputes between neighbours to a question about registration
  const picks = [], used = new Map();
  for (const c of uniq) { const n = used.get(c.d) || 0; if (n >= 2 || (n >= 1 && picks.length < 2)) continue; picks.push(c); used.set(c.d, n + 1); if (picks.length === 3) break; }
  $("#picks").innerHTML = picks.length ? `<h3 class="picks-head">מה כתוב במסמכים</h3><div class="extract">${picks.map(c => `<p>"${highlight(c.s, re)}"<button class="cite" data-open="${esc(D[c.d].id)}" aria-label="פתיחת תוצאה ${list.indexOf(c.d) + 1}: ${esc(D[c.d].title)}" title="${esc(D[c.d].title)}">${list.indexOf(c.d) + 1}</button></p>`).join("")}</div>
    <div class="extract-note">המשפטים מועתקים כלשונם מהמסמכים, בלי ניסוח של מודל שפה. משפט מתוך פסק דין יכול להיות גם טענה של צד, ולכן כדאי לפתוח את המסמך. המספר מפנה לתוצאה ברשימה.</div>` : "";
}

/* what was searched besides the words as typed: their other forms, and close words from lexicon.js. Always said, and can be turned off */
function formsLine() {
  const all = last.hl?.forms || [], chip = (t, n) => `<button type="button" class="form" data-q="=${esc(t)}" title="חיפוש הצורה הזאת בלבד">${esc(t)}${n ? `<small>${nf(n)}</small>` : ""}</button>`;
  const near = [...new Set([...all.flatMap(f => f.syn || []), ...(last.hl?.related || [])])].filter(w => !all.some(f => f.term === w));
  const syn = near.length ? `<p class="close-line">חיפשנו גם מילים קרובות: ${near.slice(0, 8).map(w => `<b>${esc(w)}</b>`).join(", ")}. <button type="button" class="link" data-nosyn="1">בלי מילים קרובות</button></p>` : !$("#opt-syn").checked && !last.exact ? `<p class="close-line">החיפוש היה בלי מילים קרובות. <button type="button" class="link" data-nosyn="0">להוסיף אותן</button></p>` : "";
  const fs = all.filter(f => !f.term.endsWith("*") && f.term.length >= 3 && f.forms.length > 1);
  if (!fs.length || tokenize(state.q).length > 6) return syn;
  const rows = fs.map(f => `<div><b>${esc(f.term)}</b> ${f.forms.slice(0, 8).map(([t, n]) => chip(t, n)).join("")}${f.forms.length > 8 ? `<span class="muted"> ועוד ${nf(f.forms.length - 8)}</span>` : ""}</div>`);
  return `${syn}<details class="forms-line"><summary>הצורות שחיפשנו</summary><div>${rows.join("")}<div class="muted small">המספר הוא כמות המסמכים. לחיצה על צורה מחפשת אותה בלבד.</div></div></details>`;
}

const metaLine = (doc, full) => `<span class="src s-${doc.src}">${esc(doc.src === "verdicts" ? doc.kind : SRC[doc.src].one)}</span>${doc.date ? `<span class="num">${fmtDate(doc.date)}</span>` : doc.src === "reports" && doc.year ? `<span class="num">${doc.year}</span>` : ""}${doc.outcome && doc.outcome !== "לא זוהה" ? `<span class="badge ${outcomeClass(doc.outcome)}">${esc(doc.outcome)}</span>` : ""}${doc.office ? `<span>${esc(doc.office)}</span>` : ""}${doc.decider ? `<span>${esc(doc.decider)}</span>` : ""}${doc.case && ruling(doc) ? `<span>תיק <bdi class="num">${esc(doc.case)}</bdi></span>` : ""}${doc.city && full ? `<span>${esc(doc.city)}</span>` : ""}`;

/** an appeal in two quotes from the decision. When neither has the words of the search, the passage that does is added (found). */
function appealLines(doc, re, found) {
  const [about, why] = LINES[doc.id], name = doc.outcome === "נדחתה" ? "למה נדחה" : doc.outcome === "התקבלה" ? "למה התקבל" : "הנימוק", a = highlight(about, re), w = highlight(why, re);
  return `<div class="ap">${about ? `<p><b>על מה הערר</b> ${a}</p>` : ""}${why ? `<p><b>${name}</b> ${w}</p>` : ""}${found && !/<mark/.test(a + w) ? `<p class="snip"></p>` : ""}</div>`;
}
function renderList() {
  if (!LINES && last.list.slice(0, state.shown).some(d => D[d].src === "appeals")) { const me = run; ensureLines().then(() => { if (LINES && me === run) { $("#list").classList.add("calm"); renderList(); } }); }
  const {list} = last, re = hlRegex(last.hl);
  if (!list.length) { $("#list").innerHTML = `<li class="empty">אין תוצאות להצגה.${nFilters() ? ` <button class="link" data-clear="1">ניקוי הסינון</button>` : ""}</li>`; $("#more").hidden = true; return; }
  $("#list").innerHTML = list.slice(0, state.shown).map((d, i) => {
    const doc = D[d], occ = last.hl?.occ?.get(d) || 0, semOnly = last.sem.has(d) && re && !occ;
    return `<li class="item" data-i="${d}">
      <div class="meta"><span class="num rank">${i + 1}</span>${metaLine(doc)}${semOnly ? `<span class="sem">קרוב במשמעות</span>` : ""}${occ ? `<span class="occ">${occ === 1 ? "הופעה אחת" : nf(occ) + " הופעות"}</span>` : ""}</div>
      <h3 aria-level="2"><a href="#doc=${encodeURIComponent(doc.id)}" data-open="${esc(doc.id)}">${highlight(doc.title, re)}</a></h3>
      ${doc.crumb ? `<div class="crumb">${esc(doc.crumb)}</div>` : ""}
      ${LINES?.[doc.id] ? appealLines(doc, re, !!re) : `<div class="snip">${highlight(doc.summary || (doc.n ? "" : "המסמך פורסם בלי טקסט שאפשר לחלץ. הקישור מוביל למקור."), re)}</div>`}
      <div class="row-end"><div class="chips">${doc.issues.slice(0, 3).map(x => `<button class="chip" data-add="issue" data-v="${esc(x)}">${esc(x)}</button>`).join("")}</div>
        <div class="row-actions"><a href="#doc=${encodeURIComponent(doc.id)}" data-open="${esc(doc.id)}">פתיחה</a><a href="${esc(doc.url)}" target="_blank" rel="noopener">למקור הרשמי</a></div></div></li>`;
  }).join("");
  $("#more").hidden = list.length <= state.shown;
  if (re || last.passages.size) fillSnippets(run, re);
}
/** the passage that matched replaces the summary once its text arrives; the box keeps its height (see .snip) */
function fillSnippets(me, re) {
  for (const li of $$("#list .item")) {
    const d = +li.dataset.i, doc = D[d]; if (!doc.n) continue;
    getText(doc.id).then(t => { if (me !== run || !t) return; const box = $(".snip", li), s = box && snippet(t, d, re); if (s) box.innerHTML = s; });
  }
}
function snippet(body, d, re) {
  const r = last.passages.has(d) ? SEM.range(last.passages.get(d)) : null;
  const from = r ? body.slice(...r) : body, pos = [];
  if (re) for (const m of from.matchAll(re)) { if (!pos.length || m.index - pos[pos.length - 1] > 240) pos.push(m.index); if (pos.length === 2) break; }
  if (pos.length) return pos.map(p => {
    const a = p < 100 ? 0 : from.indexOf(" ", p - 100) + 1, b = from.indexOf(" ", Math.min(from.length, p + 150));
    return (a ? "…" : "") + highlight(from.slice(a, b < 0 ? from.length : b).replace(/\s+/g, " ").trim(), re);
  }).join(" ") + "…";
  if (r) { const t = from.replace(/\s+/g, " "); return highlight(t.length > 330 ? t.slice(0, t.lastIndexOf(" ", 330)) + "…" : t, re); }
  return null;
}
function renderActive() {
  const chips = [];
  for (const [k, set] of Object.entries(state.f)) for (const v of set) { const l = FACETS[k].label ? FACETS[k].label(v) : v; chips.push(`<button data-rm="${k}" data-v="${esc(v)}" aria-label="הסרת הסינון ${esc(l)}"><span aria-hidden="true">✕</span> ${esc(l)}</button>`); }
  if (state.y1 || state.y2) chips.push(`<button data-rm="years"><span aria-hidden="true">✕</span> ${state.y1 === state.y2 ? state.y1 : `${state.y1 || "…"}–${state.y2 || "…"}`}</button>`);
  $("#active").innerHTML = chips.join("");
  $$("#sources button").forEach(b => b.setAttribute("aria-pressed", state.f.src.has(b.dataset.srcf)));
}
/* ---- my searches: the saved ones stay in this browser, the recent ones until the tab closes. Nothing is sent anywhere. ---- */
const store = {
  get: (box, k) => { try { return JSON.parse(window[box].getItem(k)) || []; } catch { return []; } },
  set: (box, k, v) => { try { window[box].setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const SAVED = ["localStorage", "tabu-saved"], RECENT = ["sessionStorage", "tabu-recent"];
const filterText = () => Object.entries(state.f).flatMap(([k, set]) => [...set].map(v => FACETS[k].label ? FACETS[k].label(v) : v)).concat(state.y1 || state.y2 ? [state.y1 === state.y2 ? String(state.y1) : `${state.y1 || "…"}–${state.y2 || "…"}`] : []).join(" · ");
const current = () => ({h: searchHash(), t: state.q, f: filterText(), m: state.mode === "exact" ? "מילים מדויקות" : "", n: last.list.length});
function rememberSearch() {
  if (!state.q) return;
  const x = current(); store.set(...RECENT, [x, ...store.get(...RECENT).filter(o => o.t !== x.t)].slice(0, 8));
}
function renderMine() {
  const saved = store.get(...SAVED), recent = store.get(...RECENT).filter(o => !saved.some(x => x.h === o.h));
  $("#mine-n").hidden = !saved.length; $("#mine-n").textContent = saved.length;
  const row = (o, i, mine) => `<li><a href="#${esc(o.h)}" data-go="${esc(o.h)}"><b>${esc(o.t || o.f || "כל המסמכים")}</b><small>${esc([o.t ? o.f : "", o.m, o.n ? docs(o.n) : ""].filter(Boolean).join(" · "))}</small></a>
    <span class="mine-act">${mine ? `<button type="button" class="link" data-sharesaved="${i}">העתקת קישור</button><button type="button" class="link" data-forget="${i}" aria-label="מחיקת החיפוש ${esc(o.t || o.f)}">מחיקה</button>` : `<button type="button" class="link" data-keep="${esc(o.h)}">שמירה</button>`}</span></li>`;
  $("#mine-saved").innerHTML = saved.length ? saved.map((o, i) => row(o, i, true)).join("") : `<li class="mine-none">עוד לא שמרתם חיפוש. מחפשים או מסננים, ולוחצים על "שמירת החיפוש" מעל התוצאות.</li>`;
  $("#mine-recent").innerHTML = recent.map((o, i) => row(o, i, false)).join(""); $("#mine-recent-box").hidden = !recent.length;
  renderSave();
}
/** the button above the results: says what it does, and afterwards that it was done */
function renderSave() {
  const b = $("#save"), any = !!(state.q || nFilters()), on = any && store.get(...SAVED).some(o => o.h === searchHash());
  b.hidden = !any; b.setAttribute("aria-pressed", on); b.classList.toggle("on", on); $("span", b).textContent = on ? "החיפוש נשמר" : "שמירת החיפוש";
}
function toggleSave() {
  count("save");
  const x = current(), all = store.get(...SAVED), had = all.some(o => o.h === x.h);
  if (!store.set(...SAVED, had ? all.filter(o => o.h !== x.h) : [x, ...all].slice(0, 50))) { toast("הדפדפן לא מאפשר שמירה. אפשר לשמור את כתובת העמוד במקום."); return; }
  renderMine(); toast(had ? "החיפוש הוסר מהרשימה" : 'נשמר. חוזרים אליו מהכפתור "החיפושים שלי"', 4200);
}
/** one tap on a kind of document, right above the results */
function renderQuick() {
  const n = srcCounts(), on = state.f.src, box = $("#quick");
  if (!box.childElementCount) box.innerHTML = `<button type="button" data-kind="">הכול</button>` + Object.entries(SRC).map(([k, x]) => `<button type="button" data-kind="${k}">${x.short}<small></small></button>`).join("");
  for (const b of box.children) {
    const k = b.dataset.kind; b.setAttribute("aria-pressed", k ? on.has(k) : !on.size);
    if (!k) b.textContent = raw?.smart && state.q ? "הקרובים ביותר" : "הכול";            // in a search by meaning every type has its own closest documents, so the types add up to more
    if (k) { b.className = n.get(k) ? "" : "zero"; b.lastElementChild.textContent = nf(n.get(k) || 0); }
  }
}

/* ================= document ================= */
let docCur = {doc: null, marks: [], i: 0, text: ""};
/** a letter to the unit, opened in the visitor's own mail program: nothing is sent from the site */
const report = d => `mailto:ArielNev@justice.gov.il?subject=${encodeURIComponent("טעות במאגר הטאבו: " + (d.case || d.title).slice(0, 80))}&body=${encodeURIComponent(`המסמך: ${d.title}\n${linkTo(d.id)}\n\nמה לא נכון:\n`)}`;
const WARN = `<div class="warn">הטקסט חולץ אוטומטית מהקובץ שפורסם, וייתכנו בו שיבושים. הנוסח המחייב הוא המסמך המקורי.</div>`;
const WARN_OCR = `<div class="warn">המסמך פורסם כתמונה סרוקה, והטקסט כאן הוא תוצאה של זיהוי תווים אוטומטי. ייתכנו בו שגיאות קריאה. הנוסח המחייב הוא המסמך המקורי.</div>`;
const warnOf = d => d.src === "laws" ? WARN_LAW : MORE?.[d.id]?.ocr ? WARN_OCR : WARN;
const WARN_LAW = `<div class="warn">נוסח נוח לקריאה מתוך ספר החוקים הפתוח בוויקיטקסט. הנוסח המחייב הוא זה שפורסם ברשומות.</div>`;
async function openDoc(id, push = true, focusSimilar = false, quote = "") {
  const doc = byId.get(id); if (!doc) return;
  if (docCur.doc !== doc) count("doc");
  const re = hlRegex(last.hl), dlg = $("#doc");
  $("#doc-title").innerHTML = highlight(doc.title, re);
  $("#doc-meta").innerHTML = metaLine(doc, true) + (doc.pages ? `<span>${nf(doc.pages)} עמ'</span>` : "") + (doc.crumb ? `<span class="crumb">${esc(doc.crumb)}</span>` : "");
  $("#doc-actions").innerHTML = `<a class="main" href="${esc(doc.url)}" target="_blank" rel="noopener">${doc.src === "laws" ? "הנוסח בוויקיטקסט" : doc.src === "procedures" ? "הנוהל ב־gov.il" : "המסמך המקורי"}</a>${doc.src === "procedures" ? `<button type="button" data-view="procedures" data-psec="${esc(doc.id)}">הסבר וסעיפים קשורים</button>` : ""}`
    + `<button type="button" data-tofacts="1" class="phone">פרטים וקישורים</button>${doc.src === "verdicts" ? `<button type="button" data-docmap="${esc(doc.id)}" id="doc-map" hidden>על המפה</button>` : ""}<button type="button" data-cite="${esc(doc.id)}">העתקת ציטוט</button><button type="button" data-copy="${esc(doc.id)}">העתקת קישור</button><a href="${esc(report(doc))}" data-count="report">מצאתי טעות</a>`;
  const sum = s => ["verdicts", "appeals"].includes(doc.src) && s ? `<b>${esc(doc.sk || "תקציר")}</b>${highlight(s, re)}` : "";
  $("#doc-summary").innerHTML = sum(doc.summary);
  $("#doc-text").innerHTML = doc.n ? `<p class="muted">הטקסט נטען…</p>` : `<p class="muted">לא היה אפשר לחלץ טקסט מהמסמך הזה. אפשר לקרוא אותו במקור הרשמי.</p>`;
  $("#doc-side").innerHTML = "";
  $("#find-in").value = ""; $("#find-count").textContent = "";
  if (!dlg.open) dlg.showModal();
  $(".doc-in").scrollTop = 0; $(".doc-main").scrollTop = 0; $(".doc-body").scrollTop = 0;
  docCur = {doc, marks: [], i: 0, text: ""};
  if (push) nav = true;
  writeHash(id);
  if (doc.src === "verdicts") ensurePlaces().then(P => { if (docCur.doc === doc && P.pts[doc.id]?.[0]) $("#doc-map").hidden = false; }, () => {});
  const [txt] = await Promise.all([doc.n ? getText(doc.id) : "", ensureMore().catch(() => ({})), doc.src === "appeals" ? ensureLines() : 0]);
  if (docCur.doc !== doc) return;
  const m = MORE?.[doc.id] || {};
  $("#doc-summary").innerHTML = LINES?.[doc.id] ? appealLines(doc, re, false) + `<p class="small muted">שני המשפטים מועתקים מההחלטה. מודל שפה בחר אותם.</p>` : sum(m.summary || doc.summary);
  docCur.text = txt;
  if (m.ocr) $("#doc-meta").insertAdjacentHTML("beforeend", `<span class="ocr">טקסט מזיהוי תווים</span>`);
  const at = quote && txt ? txt.match(new RegExp(quote.split(/\s+/).map(reEsc).join("\\s+"))) : null;
  if (txt) $("#doc-text").innerHTML = warnOf(doc) + (at ? paragraphs(txt.slice(0, at.index)) + `<div class="said-here" id="said-here">${paragraphs(at[0])}</div>` + paragraphs(txt.slice(at.index + at[0].length)) : paragraphs(txt, re));
  renderSide(doc, m);
  if (at) { docCur.marks = []; $("#find-count").textContent = ""; setTimeout(() => $("#said-here")?.scrollIntoView({block: "center"}), 60); return; }
  collectMarks(!focusSimilar && !!state.q && innerWidth > 860);
  if (focusSimilar) $("#doc-similar")?.scrollIntoView({block: "nearest"});
}
const paragraphs = (t, re) => t.split("\n").filter(x => x.trim()).map(x => `<p>${highlight(x, re)}</p>`).join("");
function renderSide(doc, m) {
  const tg = (label, k, vals, fmt) => vals.length ? `<div class="taggroup"><b>${label}</b><div class="chips">${vals.map(v => `<button class="chip" data-add="${k}" data-v="${esc(v)}">${esc(fmt ? fmt(v) : v)}</button>`).join("")}</div></div>` : "";
  const li = (d, extra = "") => `<li><span><a href="#doc=${encodeURIComponent(d.id)}" data-open="${esc(d.id)}">${esc(d.title)}</a>${extra}<br><span class="muted small">${esc(d.src === "verdicts" ? d.kind : SRC[d.src].one)}${d.date ? " · " + fmtDate(d.date) : ""}${d.outcome && d.outcome !== "לא זוהה" ? " · " + esc(d.outcome) : ""}</span></span></li>`;
  const rows = [["תאריך בסוף המסמך", m.signed ? `${fmtDate(m.signed)}, וברשימה של gov.il ${fmtDate(doc.date)}` : ""], ["תובעים", m.parties?.[0]], ["נתבעים", m.parties?.[1]], ["באי כוח", m.lawyers], ["כתובת", [m.street, doc.city].filter(Boolean).join(", ")], ["גוש וחלקה", m.block ? `גוש ${m.block}${m.plot ? ` חלקה ${m.plot}` : ""}` : ""]].filter(r => r[1]);
  const i = D.indexOf(doc), citing = doc.src === "laws" ? CORE.filter(d => d.sec.includes(i)) : [];
  const LAB = ["קשור", "דומה", "דומה מאוד"], NOT = {laws: 1, procedures: 1, reports: 1};
  $("#doc-side").innerHTML = (rows.length ? `<h3>פרטי התיק</h3><dl class="facts-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : "")
    + (citing.length ? `<h3>${citing.length === 1 ? "פסק דין אחד מצטט" : nf(citing.length) + " פסקי דין והחלטות מצטטים"} את הסעיף</h3><ol class="mini">${citing.slice(0, 6).map(d => li(d)).join("")}</ol>${citing.length > 6 ? `<button class="btn small-btn" data-add="sec" data-v="${esc(doc.id)}">הצגת כולם</button>` : ""}` : "")
    + (doc.sec.length ? `<h3>סעיפי חוק שמוזכרים כאן</h3><ul class="secs">${doc.sec.slice(0, 14).map(s => `<li><a href="#doc=${encodeURIComponent(D[s].id)}" data-open="${esc(D[s].id)}">${esc(D[s].title)}</a></li>`).join("")}</ul>` : "")
    + (m.similar?.length ? `<h3 id="doc-similar">מסמכים דומים</h3><ol class="mini">${m.similar.map(([o, l]) => byId.has(o) ? li(byId.get(o), NOT[doc.src] ? "" : ` <span class="simlab l${l}">${LAB[l]}</span>`) : "").join("")}</ol>` : "")
    + `<h3>תגיות</h3>` + tg("נושא", "topic", doc.topic === undefined ? [] : [String(doc.topic)], v => shortLabel(TOPICS[+v]?.label)) + tg("סוגיות", "issue", doc.issues) + tg("חקיקה", "law", doc.laws)
    + (m.kw?.length ? `<div class="taggroup"><b>ביטויים מאפיינים</b><div class="chips">${m.kw.map(k => `<button class="chip" data-q="${esc(k)}">${esc(k)}</button>`).join("")}</div></div>` : "")
    + (ruling(doc) ? `<div class="provenance"><b>מאיפה הנתונים:</b> הצדדים, התאריך, הלשכה והמפקח לפי gov.il, ובהיעדרם לפי ראש המסמך. התוצאה: ${esc(OUT_SRC[m.out_src] || "לא זוהתה")}. הסוגיות וסעיפי החוק זוהו אוטומטית.${m.aliases?.length ? ` המסמך פורסם ב־gov.il יותר מפעם אחת, והעותקים אוחדו.` : ""}</div>` : "");
}
const OUT_SRC = {rule: "זוהתה אוטומטית מפסקאות הסיום", "model read": "סווגה בקריאה של מודל שפה", none: "לא זוהתה", conflict: "לא זוהתה, כי בפסקאות הסיום יש ניסוחים סותרים", "no text": "לא זוהתה, כי אין טקסט", "no file": "לא זוהתה, כי אין קובץ"};
/* ---- find inside the open document ---- */
function collectMarks(scroll = true) { docCur.marks = $$("#doc-text mark"); docCur.i = scroll ? 0 : -1; showFind(scroll); }
function showFind(scroll = true) {
  const n = docCur.marks.length;
  $("#find-count").textContent = n ? (docCur.i < 0 ? `${nf(n)} הופעות` : `${docCur.i + 1} / ${n}`) : ($("#find-in").value ? "אין הופעות" : "");
  docCur.marks.forEach((m, j) => m.classList.toggle("cur", j === docCur.i));
  if (n && scroll) setTimeout(() => docCur.marks[docCur.i]?.scrollIntoView({block: "center", behavior: reduce ? "auto" : "smooth"}), 60);
}
function findInDoc(q) {
  if (!docCur.text) return;
  const re = q ? new RegExp(reEsc(normalize(q)).replace(/["']/g, "[\"'״׳]?"), "giu") : hlRegex(last.hl);
  $("#doc-text").innerHTML = warnOf(docCur.doc) + paragraphs(docCur.text, re);
  collectMarks();
}
const stepFind = k => { const n = docCur.marks.length; if (n) { docCur.i = docCur.i < 0 ? (k > 0 ? 0 : n - 1) : (docCur.i + k + n) % n; showFind(); } };
function closeDoc() { const d = $("#doc"); if (d.open) d.close(); }
/** closing by hand also steps back over the documents that were opened, so the next "back" does not reopen them */
function leaveDoc() { const n = docSteps; docSteps = 0; closeDoc(); if (n) window.history.go(-n); }
const linkTo = id => location.origin + location.pathname + "#doc=" + encodeURIComponent(id);
function citation(d) {
  if (d.src === "laws") return `${d.title}. ${linkTo(d.id)}`;
  if (d.src === "procedures") return `הרשות לרישום והסדר זכויות מקרקעין, נוהל ${d.case}, "${d.title}". ${d.url}`;
  if (d.src === "reports") return `הרשות לרישום והסדר זכויות מקרקעין, ${d.title}. ${d.url}`;
  return `${d.kind}${d.case ? ` בתיק ${d.case}` : ""}${d.office ? ` (המפקחים על רישום מקרקעין, ${d.office})` : ""}, ${d.title}${d.date ? ` (${fmtDate(d.date)})` : ""}. ${linkTo(d.id)}`;
}

/* ================= views ================= */
const TAB = {paths: "search", topics: "insights", authority: "insights", about: "insights", quality: "insights"};      // which of the four main tabs a page belongs to
const TITLES = {search: "שאלו את הטאבו", paths: "מה קרה אצלכם", map: "על המפה", procedures: "נהלים", insights: "מפות ותובנות", topics: "נושאים", authority: "על הרשות", about: "אודות", quality: "איכות הנתונים"};
function setView(v, push = true, anchor = null) {
  if (!Object.hasOwn(TITLES, v)) v = "search";
  const same = state.view === v; if (!same) $("#better")?.remove();
  state.view = v;
  const tab = TAB[v] || v, here = (b, on, cur) => { b.classList.toggle("on", on); cur ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); };
  $$(".nav button").forEach(b => here(b, b.dataset.view === tab, b.dataset.view === v || (b.dataset.view === tab && tab === "insights")));
  $("#subbar").hidden = tab !== "insights";
  $$("#subbar a").forEach(b => { const on = b.dataset.view === v, r = b.parentElement; here(b, on, on); if (on && r.scrollWidth > r.clientWidth) r.scrollLeft += b.getBoundingClientRect().left + b.offsetWidth / 2 - innerWidth / 2; });
  if (!same) count("view_" + v);
  document.title = v === "search" ? "שאלו את הטאבו · פסקי דין, עררים, נהלים וחוקי מקרקעין" : `${TITLES[v]} · שאלו את הטאבו`;
  const show = () => {
    $$(".view").forEach(s => s.hidden = s.id !== "view-" + v);
    if (v === "insights") { drawPerspective(); if (!$("#official").childElementCount) renderOfficial($("#official"), REL, {open: openDoc}).catch(e => console.error(e)); }
    if (v === "map") showMap();
    if (v === "paths") PATHS.show(pathArg).then(p => { if (p) document.title = `${p.title} · שאלו את הטאבו`; }).catch(e => { console.error(e); $("#pa-page").innerHTML = `<p class="notice">העמוד לא נטען. רעננו ונסו שוב.</p>`; });
    if (v === "procedures") { const a = procArgs; procArgs = {}; showProcedures(a).catch(e => console.error(e)); }
    if (v === "quality") renderQuality().catch(e => console.error(e));
    if (v === "about") playLogo();
    observeReveal();
    if (anchor) $(anchor)?.scrollIntoView({behavior: reduce ? "auto" : "smooth"}); else if (!same) scrollTo({top: 0, behavior: "auto"});
  };
  show();
  if (push) { nav = nav || !same; writeHash(); }
}

/* ---- paths by situation ---- */
let pathArg = "";
const PATHS = createPaths({json, esc, nf, title: id => byId.get(id)?.title || ""});
function openPath(id) { closeDoc(); pathArg = id; count("path"); nav = true; state.view = ""; setView("paths"); }
function pathAll(id) { const p = PATHS.get(id); clearFilters(); $("#q").value = ""; state.f.issue = new Set(p.issues); state.f.src = new Set([p.src || "verdicts"]); nav = true; setView("search"); search(); toResults(); }

/* ---- the map: loaded when its tab first opens ---- */
let mapArgs = {};
async function showMap() {
  MAP ??= (await import(`./mapview.js?${REL}`)).createMap({REL, D, byId, esc, nf, fmtDate, reduce, places: ensurePlaces,
    hits: () => {
      const on = state.q || nFilters(), ids = (on ? last.list.map(d => D[d]) : D).filter(d => d.src === "verdicts").map(d => d.id);
      return {ids, label: on ? `${nf(ids.length)} שמתאימים ל${state.q ? `חיפוש "${state.q}"` : "סינון"}${state.q && nFilters() ? " ולסינון" : ""}` : ""};
    },
    scope: () => { clearFilters(); $("#q").value = ""; state.q = ""; raw = {q: "", empty: true, exact: false, hl: null, notice: "", scores: new Map(D.map((_, i) => [i, 0]))}; show({calm: true, me: ++run}); },
    sync: () => { if (state.view === "map" && !$("#doc").open) writeHash(); }});
  const a = mapArgs; mapArgs = {}; await MAP.show(a);
}

async function drawPerspective() {
  G ??= await json("graph.json");
  $("#persp").innerHTML = PERSPECTIVES.map(p => `<button type="button" aria-pressed="${p.id === state.persp}" class="${p.id === state.persp ? "on" : ""}" data-persp="${p.id}">${p.name}<small>${p.sub}</small></button>`).join("");
  const filtered = state.q || nFilters();
  const go = o => { for (const [k, v] of Object.entries(o)) { if (k === "y") { state.y1 = state.y2 = v; syncYears(); } else state.f[k] = new Set([v]); } setView("search"); search(); toResults(); };
  const ctx = {D: CORE, ALL: D, TOPICS, G, STATS, color, hits: filtered ? new Set(last.list.map(d => D[d].id)) : null, open: id => openDoc(id), filter: go,
    tools: list => { $("#viz-tools").innerHTML = list.map(([t, l], i) => `<button type="button" data-tool="${i}" aria-label="${l}">${t}</button>`).join(""); $$("#viz-tools button").forEach((b, i) => b.onclick = list[i][2]); },
    relegend: () => drawPerspective()};
  $("#viz-tools").innerHTML = "";
  const res = draw(state.persp, ctx, $("#viz-holder"), $("#tip"));
  $("#viz").classList.toggle("wide", state.persp !== "map");
  $("#viz-insight").innerHTML = `<h4 aria-level="2">מה רואים כאן${filtered ? " (לפי החיפוש הנוכחי)" : ""}</h4>${res.insight}`;
  $("#viz-legend").innerHTML = res.legend;
  $$("#viz-legend [data-focus]").forEach(b => b.onclick = () => { const f = res.onLegend(b.dataset.focus); $$("#viz-legend [data-focus]").forEach(x => x.classList.toggle("on", String(f) === x.dataset.focus)); });
  $$("#viz-legend [data-outcome]").forEach(b => b.onclick = () => go({outcome: b.dataset.outcome}));
}

/* generic titles ("עיון", "תיקון צו רישום בית משותף") repeat, so they get the first words of the summary or the case number */
function topicLine(d) {
  const t = d.title, cut = s => s.length > 80 ? s.slice(0, 80).replace(/\s+\S*$/, "") + "…" : s;
  if (/ נ' /.test(t)) return cut(t);
  return d.summary && t.length < 45 ? cut(`${t}: ${d.summary}`) : cut(t) + (d.case_no ? ` (${d.case_no})` : "");
}
function renderTopics() {
  $("#topics").innerHTML = [...TOPICS].sort((a, b) => b.size - a.size).map(t => {
    const known = t.outcomes.filter(([o]) => OUTCOMES.includes(o)), total = known.reduce((s, [, n]) => s + n, 0);
    return `<article class="card" style="--c:${color(t.id)}">
      <h3 aria-level="2">${esc(shortLabel(t.label))}</h3>
      ${t.blurb ? `<p class="blurb">${esc(t.blurb)}</p>` : ""}
      <div class="meta"><span class="num">${docs(t.size)}</span>${t.years ? `<span class="num">${t.years[0]}–${t.years[1]}</span>` : ""}</div>
      ${total >= 8 ? `<div class="obar" role="img" aria-label="${esc(known.map(([o, n]) => `${o}: ${n}`).join(", "))}">${known.map(([o, n]) => `<span title="${esc(o)}: ${n}" style="width:${100 * n / total}%;background:${OUT_COLOR[o]}"></span>`).join("")}</div>` : ""}
      <ol>${t.representative.slice(0, 3).map(id => { const d = byId.get(id); return d ? `<li><a href="#doc=${encodeURIComponent(id)}" data-open="${esc(id)}">${esc(topicLine(d))}</a></li>` : ""; }).join("")}</ol>
      <button class="btn" type="button" data-topic="${t.id}">הצגת ${docs(t.size)}</button>
    </article>`;
  }).join("");
}

/* inline the animated SVG logo each time About opens, so its animation plays from the start */
let logoSvg = null;
async function playLogo() {
  const box = $("#an-logo"); if (!box) return;
  logoSvg ??= await fetch("media/ariel-nevo-logo.svg?" + REL).then(r => r.text()).catch(() => null);
  if (logoSvg) box.innerHTML = logoSvg;
}

let Q = null;
async function renderQuality() {
  if (Q) return;
  Q = await json("quality.json");
  const N = {"gov.il": "gov.il", "document heading": "ראש המסמך", rule: "כללים אוטומטיים", "model read": "קריאה של מודל שפה", none: "לא זוהתה", conflict: "ניסוחים סותרים", "struck?": "לא זוהתה", "no text": "אין טקסט", "no file": "אין קובץ", missing: "חסר", "חסר": "חסר"};
  const cols = ["#0e6b63", "#c5773f", "#2b6cb0", "#8a7aa8"], bad = k => /none|conflict|struck|no text|no file|missing|חסר|^$/.test(k);
  const row = (f, how, cov) => {
    const ent = Object.entries(cov).sort((a, b) => bad(a[0]) - bad(b[0]) || b[1] - a[1]), tot = ent.reduce((s, [, n]) => s + n, 0) || 1;
    return `<tr><th scope="row">${f}</th><td>${how}</td><td><div class="covbar" aria-hidden="true">${ent.map(([k, n], i) => `<i style="width:${100 * n / tot}%;background:${bad(k) ? "var(--line)" : cols[i % 4]}"></i>`).join("")}</div><span class="small">${ent.map(([k, n]) => `${esc(N[k] || k || "חסר")} ${nf(n)}`).join(" · ")}</span></td></tr>`;
  };
  const HOW = {parties: ["צדדים", "שדות הצדדים ב־gov.il, ובהיעדרם כותרת המסמך"], date: ["תאריך", "התאריך שברשימה של gov.il"], office: ["לשכה", "שדה הלשכה ב־gov.il"], decider: ["מפקח", "שם המפקח כפי שפורסם ב־gov.il"],
    city: ["יישוב", "שדה היישוב ב־gov.il, באיות אחיד"], block: ["גוש וחלקה", "שדות הגוש והחלקה ב־gov.il"], outcome: ["תוצאה", "קריאה של פסקאות הסיום בידי מודל שפה. בהכרעות שהניסוח שלהן חד־משמעי, כללים אוטומטיים"], summary: ["תקציר", "התקציר הרשמי ב־gov.il, ובהיעדרו פסקת הפתיחה של המסמך"]};
  const s = Q.by_source;
  $("#quality").innerHTML = `
    <div class="pillars"><div><b class="num">${nf(Q.unique)}</b><span>פריטים במאגר, מחמישה מקורות</span></div><div><b class="num">${nf(Q.listed.verdicts)}</b><span>רשומות של המפקחים ב־gov.il, שהן ${nf(s.verdicts)} מסמכים שונים</span></div>
      <div><b class="num">${nf(Q.with_text)}</b><span>פסקי דין והחלטות עם טקסט מלא, מתוך ${nf(Q.both)}</span></div><div><b class="num">${Q.sections_coverage}%</b><span>מפסקי הדין וההחלטות מקושרים לסעיף חוק אחד לפחות</span></div></div>
    <h3 aria-level="2">מאיפה המסמכים</h3>
    <div class="tw"><table class="q"><thead><tr><th scope="col">מקור</th><th scope="col">פריטים</th><th scope="col">איך עובד</th></tr></thead><tbody>
      <tr><th scope="row"><a href="https://www.gov.il/he/Departments/DynamicCollectors/tabu_search_verdict" target="_blank" rel="noopener">פסקי דין של המפקחים</a></th><td class="num">${nf(s.verdicts)}</td><td>כל ${nf(Q.listed.verdicts)} הרשומות שב־gov.il. פסקי דין שפורסמו פעמיים אוחדו, גם כשהם רשומים בשני תאריכים.</td></tr>
      <tr><th scope="row"><a href="https://www.gov.il/he/Departments/DynamicCollectors/land-appeals" target="_blank" rel="noopener">החלטות בעררים</a></th><td class="num">${nf(s.appeals)}</td><td>${nf(Q.listed.appeals)} רשומות ב־gov.il, אחת מהן ריקה ואחת כפולה. השמות בהחלטות האלה שונו בידי המפרסם, לשמירה על הפרטיות.</td></tr>
      <tr><th scope="row"><a href="https://www.gov.il/he/pages/legal-info-1" target="_blank" rel="noopener">נהלי רישום והסדר</a></th><td class="num">${nf(s.procedures)}</td><td>קובץ הנהלים חולק לנהלים לפי תוכן העניינים שלו. כותרות בלי טקסט לא נכללו.</td></tr>
      <tr><th scope="row"><a href="https://www.gov.il/he/pages/laws_and_regulations_land_registry" target="_blank" rel="noopener">חוקים, תקנות ופקודות</a></th><td class="num">${nf(s.laws)}</td><td>החיקוקים שהרשות מפנה אליהם, סעיף אחר סעיף. הנוסח מספר החוקים הפתוח בוויקיטקסט, ברישיון <span lang="en" dir="ltr">CC BY-SA 4.0</span>.</td></tr>
      <tr><th scope="row"><a href="https://www.gov.il/he/departments/dynamiccollectors/activity-reports" target="_blank" rel="noopener">דוחות פעילות</a></th><td class="num">${nf(s.reports)}</td><td>קובצי PDF, Excel ו־Word שהרשות פרסמה. מהם נלקחו הנתונים הרשמיים שבלשונית המפות.</td></tr></tbody></table></div>
    <h3 aria-level="2">כיסוי השדות בפסקי הדין</h3>
    <div class="tw"><table class="q"><thead><tr><th scope="col">שדה</th><th scope="col">איך נקבע</th><th scope="col">כיסוי</th></tr></thead><tbody>${Object.entries(HOW).filter(([k]) => Q.coverage[k]).map(([k, [f, h]]) => row(f, h, Q.coverage[k])).join("")}
      <tr><th scope="row">סוגיות</th><td>26 סוגיות שנבנו מתגיות הנושא של הרשות, ומזוהות לפי ביטויים בתקציר ובטקסט</td><td>${Q.issues_coverage}% מהמסמכים מתויגים בסוגיה אחת לפחות</td></tr></tbody></table></div>
    <h3 aria-level="2">מה חשוב לדעת לפני שמסיקים מסקנות</h3>
    <ul>
      <li><b>הפסקים הישנים דלים בפרטים.</b> ב־${nf(Q.coverage.city["חסר"])} פסקי דין מהשנים 2001–2021 פרסמה הרשות רק מספר תיק, לשכה, מפקח, תאריך ותגיות נושא. בחלקם הצדדים הושלמו מראש המסמך.</li>
      <li><b>התוצאה היא זיהוי, לא קביעה.</b> היא מתארת אם התביעה התקבלה, מנקודת המבט של מי שהגיש אותה, לפי פסקאות הסיום. בדקנו את הדיוק בקריאה חוזרת ובלתי תלויה: ב־92 מתוך 100 הכרעות שתי הקריאות הסכימו, ובאף אחת מהן לא נקבע "התקבלה" מול "נדחתה". שתי הקריאות נעשו בידי מודל שפה, ולא בידי משפטנים. רוב הפערים הם בין "התקבלה" ל"התקבלה בחלקה" ובין החלטת ביניים להחלטה סופית. לפני הסתמכות יש לקרוא את המסמך.</li>
      <li><b>השיעורים מתארים את מה שפורסם.</b> מספר ההחלטות שפורסמו קטן בהרבה ממספר התביעות שנפתחות בכל שנה (הפירוט בלשונית <a href="#" data-view="insights" data-anchor="#official">מפות ותובנות</a>), ולכן אין ללמוד מהן על הסיכוי של תביעה.</li>
      <li><b>מה חסר.</b> חמישה קבצים לא ירדו, כי הקישורים אליהם באתר gov.il שבורים, ולשלושה עררים אין שם קובץ. קובץ נוסף הוא טופס דינמי בלי טקסט. כולם מופיעים במאגר עם הפרטים שפורסמו.</li>
      <li><b>קבצים סרוקים וישנים.</b> 21 מסמכים פורסמו כתמונה, והטקסט שלהם הוא תוצאה של זיהוי תווים אוטומטי. הם מסומנים "טקסט מזיהוי תווים". ב־102 פסקי דין ישנים הגופן איבד את האותיות הסופיות, ושחזרנו אותן לפי המילים שהן משלימות.</li>
      <li><b>הטקסט חולץ אוטומטית.</b> כותרות חוזרות, מספרי עמודים ופרטי קשר של הלשכה הוסרו. טלפונים, כתובות דואר אלקטרוני ומספרי זהות הוסרו מהטקסט שמוצג כאן, בזיהוי אוטומטי. אם נשאר פרט כזה, נשמח שתכתבו לנו ונסיר אותו.</li>
      <li><b>התאריך ב־gov.il הוא לפעמים מועד הפרסום.</b> המיון והסינון הם לפי התאריך שברשימה של gov.il. ב־${nf(Q.signed.verdicts.differs + Q.signed.appeals.differs)} מסמכים התאריך שבסוף המסמך רחוק ממנו ביותר משבוע, וב־${nf(Q.signed.verdicts.over_60 + Q.signed.appeals.over_60)} מהם ביותר מחודשיים. במסמכים האלה מופיעים שני התאריכים.</li>
      <li><b>השמות מופיעים כפי שפורסמו.</b> פסקי הדין פומביים ומתפרסמים ב־gov.il עם שמות הצדדים. גם כאן אפשר לחפש לפיהם.</li>
      <li><b>החקיקה.</b> נוסח נוח לקריאה ולא נוסח רשמי. ייתכן עיכוב בעדכון תיקוני חקיקה.</li>
    </ul>
    <h3 aria-level="2">איך בודקים את החיפוש</h3>
    <p>כתבנו 68 חיפושים שלכל אחד ידוע איזה מסמך צריך להימצא: מילים קצרות, שאלות שלמות ותיאורים בלשון יומיומית. 37 שימשו לכיול ו־31 לבדיקה בלבד. בקבוצת הבדיקה המסמך הנכון הופיע ראשון ב־15 חיפושים, לעומת 11 בגרסה הקודמת, ובין עשרת הראשונים ב־20, לעומת 18. כלומר בשליש מהחיפושים הקשים המסמך עדיין לא בעמוד הראשון, וכדאי לנסות ניסוח נוסף.</p>
    <p>כשמילה שכתבתם לא נמצאת במסמכים, החיפוש מוסיף מילים קרובות, למשל "עובש" ו"רטיבות". הן מופיעות בשורה מעל התוצאות, ואפשר לוותר עליהן בלחיצה.</p>
    <h3 aria-level="2">איך נבנו התשובות בלשונית הנהלים</h3>
    <p>זו הלשונית היחידה באתר שיש בה תשובות מנוסחות. מודל שפה ניסח אותן מראש, והן קבועות: בזמן השאלה האתר רק מחפש אילו שאלות מוכנות דומות לה.</p>
    <ul>
      <li><b>קריאה.</b> מודל שפה קרא את כל הסעיפים שבתוקף ו־64 הודעות והוראות מאתר הרשות, וכתב 308 שאלות ותשובות. 218 מהן נשענות על כמה סעיפים יחד.</li>
      <li><b>ציטוט.</b> לכל שלב בתשובה צורף ציטוט. תוכנה בדקה שכל ציטוט נמצא מילה במילה בסעיף.</li>
      <li><b>ניסיון להפריך.</b> קריאה נפרדת של מודל שפה בדקה כל תשובה מול הנהלים. 201 תשובות תוקנו בשלב הזה, בעיקר תנאי או מסמך שחסרו, או ניסוח שאלה שמתאים למקרה אחר. הבדיקה לא נעשתה בידי עובדי הרשות או משפטנים.</li>
      <li><b>למה צריך לאשר את השאלה.</b> כתבנו שאלות שדומות מאוד לשאלה מוכנה, אבל פרט מכריע אחד בהן שונה, למשל המוכר נפטר ולא הקונה. החיפוש לא ידע להבדיל ביניהן. לכן תשובה מוצגת רק אחרי שבוחרים את השאלה שלה, או כשמקלידים בדיוק את אחד הניסוחים שלה. ב־25 מתוך 27 שאלות כאלה במבחן סימן האתר מה שונה. בשתיים לא סימן, ולכן חשוב לקרוא את השאלה המוכנה עד סופה.</li>
      <li><b>מבחן.</b> 110 שאלות נכתבו לפי הנהלים, בלי לראות את התשובות המוכנות. חצי שימשו לכיול, והתוצאות כאן הן של החצי השני. ב־40 מתוך 42 שאלות שיש להן תשובה בנהלים, סעיף נכון הופיע בין שלושת הראשונים, לעומת 38 בגרסה הקודמת. ב־39 מהן הוצעה שאלה מוכנה שהתשובה שלה נשענת על סעיף נכון.</li>
      <li><b>כשהנהלים שותקים.</b> ב־13 שאלות מבחן שאין להן תשובה בנהלים, האתר אמר בכולן שלא נמצאה הוראה מפורשת או הזהיר שייתכן שאין כזו. בבדיקה נוספת של 8 שאלות כאלה הוא עשה זאת ב־6, ולכן כדאי לקרוא תמיד את לשון הסעיף.</li>
    </ul>
    <h3 aria-level="2">איך נבנתה "בדיקת התיק"</h3>
    <p>כשבשאלה יש כמה נסיבות יחד, האתר מזהה את הפעולה ואת הנסיבות ומציג את הכללים שחלים עליהן. הזיהוי נעשה בדפדפן לפי מילים, ואפשר לתקן אותו בלחיצה.</p>
    <ul>
      <li><b>הכללים.</b> מודל שפה פירק את הנהלים ל־1,672 כללים קצרים, וקריאה שנייה של מודל שפה בדקה אותם מול הסעיפים. כל כלל נשען על ציטוט שנמצא מילה במילה בסעיף. עובדי הרשות לא בדקו אותם.</li>
      <li><b>מבחן בשאלות מורכבות.</b> מודל שפה בתפקיד עובד ענה על 41 שאלות מורכבות שלא שימשו לכיול, רק לפי מה שהעמוד הציג, כולל השורות המקופלות. שלושה בודקים, גם הם מודלים, השוו את התשובות לפתרון בלי לדעת מאיזו גרסה הגיעו. 94% מהפרטים שחייבים להופיע בתשובה הופיעו בה במלואם, לעומת 84% בגרסה הקודמת.</li>
      <li><b>תשובות שלמות.</b> 32 מתוך 41 התשובות היו מלאות ובלי טעות, לעומת 25 בגרסה הקודמת. כלומר בערך בתשובה אחת מחמש עדיין חסר פרט או יש טעות. בדרך כלל זה כלל שלא הוצג, ולכן אם פרט לא מופיע אי אפשר להסיק שהנהלים לא קובעים אותו.</li>
      <li><b>העתקה לעוזר AI.</b> הכפתור מעתיק את השאלה, את הכללים ואת נוסח הסעיפים. עוזר שענה רק לפיהם כלל 97% מהפרטים, ו־36 מתוך 41 תשובות היו מלאות ובלי טעות. התוצאה תלויה בעוזר שבו משתמשים.</li>
      <li><b>מה המבחן לא מראה.</b> המשתתפים היו מודלים ולא עובדי לשכה, והשאלות נכתבו לפי הנהלים ולא נלקחו מתיקים אמיתיים.</li>
    </ul>
    ${Q.map ? `<h3 aria-level="2">איך נקבע המיקום במפה</h3>
    <div class="tw"><table class="q"><thead><tr><th scope="col">לפי מה</th><th scope="col">פסקי דין</th></tr></thead><tbody>${[["p", "הגוש והחלקה שפורסמו ב־gov.il"], ["t", "הגוש והחלקה שכתובים בפתח פסק הדין"], ["a", "הכתובת"], ["g", "מרכז הגוש, כי החלקה לא אותרה או לא ידועה"], ["none", "אין מיקום, ופסק הדין לא מופיע במפה"]].map(([k, t]) => `<tr><th scope="row">${t}</th><td class="num">${nf(Q.map[k])}</td></tr>`).join("")}</tbody></table></div>
    <p>גבולות החלקות הם של המרכז למיפוי ישראל, כפי שהיו בדצמבר 2026. מספרי חלקות משתנים עם השנים, ולכן בפסק דין ישן הסימון יכול להתייחס לחלקה אחרת באותו גוש. החלטות בעררים לא מופיעות במפה, כי הפרטים בהן שונו לפני הפרסום.</p>` : ""}
    <h3 aria-level="2">שני המשפטים שמסכמים כל ערר</h3>
    <p>ברשימת העררים מופיע משפט אחד שאומר על מה הערר ומשפט אחד שאומר למה הוכרע כך. שניהם מועתקים מילה במילה מההחלטה. מודל שפה קרא כל החלטה ובחר אותם, והבחירה לא נבדקה בידי משפטנים. ב־8 מ־243 ההחלטות חסר לפחות אחד המשפטים, בדרך כלל כי אין בהן טקסט או נימוק.</p>
    <h3 aria-level="2">איך נבנו העמודים לפי מצב</h3>
    <p>מודל שפה ניסח את ההסברים לפי סעיפי החוק ובחר את הציטוטים. תוכנה בדקה שכל ציטוט נמצא מילה במילה במסמך. בבדיקה של 40 שאלות של אזרחים, קורא אחד, גם הוא מודל שפה, השווה את התשובה החדשה לתשובה של הגרסה הקודמת בלי לדעת מהי איזו: ב־33 שאלות הוא העדיף את החדשה, ב־4 את הקודמת, וב־3 הן היו שקולות. אחרי הבדיקה תוקנו המקרים שבהם התשובה לא התאימה לשאלה. משפטנים לא בדקו את העמודים.</p>
    <h3 aria-level="2">יומן עדכונים</h3>
    <ul class="small"><li><b>דצמבר 2026, גרסה 12:</b> החיפוש מבין גם מילים יומיומיות שלא כתובות במסמכים, ומסדר טוב יותר את התוצאות הראשונות. בנהלים נוספו 22 תשובות, ושאלה של "כמה זמן" או "כמה עולה" כבר לא מקבלת תשובה של כן או לא. ליד שאלה מוצעת כתוב מתי היא מתאימה רק למקרה מסוים. תוקנה התוצאה של 42 פסקי דין והחלטות אחרי קריאה חוזרת. כפתור החזרה שומר את התשובה בנהלים, סעיף נפתח בטלפון על כל המסך, ותוצאות לא מתחלפות תוך כדי קריאה.</li><li><b>דצמבר 2026, גרסה 11:</b> מתחת לחיפוש יש 14 מצבים נפוצים, כמו נזילה, ירושה או בנייה של שכן, ולכל אחד עמוד עם הוראות החוק, ציטוטים מפסקי דין והצעדים הבאים. גם תשובה לחיפוש נפתחת בתקציר כזה כשהמצב מזוהה. הציטוטים מעדיפים את דברי המפקח על פני טענות הצדדים. התפריט קוצר לארבעה חלקים. תוקנו ספרות שנקראו לא נכון ב־153 מסמכים ורווחים וסימני פיסוק בכ־1,100, והוסרו מספרי זהות נוספים. נוספו שישה פסקי דין והחלטה אחת בערר. 254 פסקי דין שהופיעו רק במספר תיק קיבלו כותרת שמתארת את הסכסוך. נוספו כפתור לדיווח על טעות וספירת שימוש בלי עוגיות.</li><li><b>דצמבר 2026, גרסה 10:</b> הגושים, החלקות והיישובים במפה נלקחים ישירות מהמרכז למיפוי ישראל, וכתובות מ־OpenStreetMap. מפת החום מוצגת מההתחלה, למפה צבעים משלה, החלקות נצבעות לפי פסק הדין, ואפשר לראות את הבניינים בתלת־ממד. מתחת למפה יש קישורים למאגרים רשמיים של משרד המשפטים על מקרקעין.</li><li><b>דצמבר 2026, גרסה 9:</b> במפה אפשר לצבוע את הנקודות לפי תוצאה, לפי שנה או לפי נושא אחד, להציג מפת חום ולבחור רקע כהה או מפורט. ליד המפה מוצג סיכום של האזור שרואים, ומתחתיה מה מייחד כל עיר ובאילו בניינים היו כמה הליכים. מכל חלקה יש קישור ל־GovMap ולהזמנת נסח רישום. לשונית המפה עברה למקום השלישי.</li><li><b>דצמבר 2026, גרסה 8:</b> מפה של פסקי הדין לפי חלקה, וחיפוש לפי גוש וחלקה. סינון מהיר יותר, שמוצא את המסמכים הקרובים ביותר בתוך הסוג שנבחר. בכל ערר מוצגים משפט שאומר על מה הוא ומשפט שמנמק את ההכרעה. אפשר לשמור חיפושים ולחזור אליהם, וכפתור החזרה של הטלפון חוזר לצעד הקודם. חלון המסמך בנייד תופס את כל המסך.</li><li><b>דצמבר 2026, גרסה 7:</b> החיפוש מזהה יחיד, רבים ונסמך גם כשסיומת המילה מתחלפת. למשל, "נזילה" מוצא עכשיו גם מסמכים שכתוב בהם רק "נזילות".</li><li><b>דצמבר 2026, גרסה 6:</b> בעמוד הרשות נוספו הגנת הקניין עם נתוני 2024–2026, סרטון, בעלי תפקידים בכירים ותרשים המבנה הארגוני. לדף האודות נוספו ציורים של קריית המשרד.</li><li><b>דצמבר 2026, גרסה 5:</b> בדיקת תיק בלשונית הנהלים: זיהוי הפעולה והנסיבות, הכללים שחלים עליהן עם ציטוט, וכללים נוספים מאותם סעיפים. העתקה מלאה יותר לעוזר AI. טבלאות בנהלים מוצגות שורה אחר שורה, ותוקנה טבלת החתימה מחדש בהנחיה המשותפת עם רמ"י.</li>
      <li><b>דצמבר 2026, גרסה 3:</b> לשונית נהלים: תשובות מצוטטות לשאלות עקרוניות, מפה של הנהלים לפי פעולה, צדדים ומסמכים, הוראות שפורסמו מחוץ לקובץ ונקודות שכדאי להבהיר. תוקנו כותרות של ארבעה סעיפים (1.1.54 ו־4.3.2 עד 4.3.4) שהיו שגויות כאן בגלל מספור כפול או חסר במקור.</li>
      <li><b>דצמבר 2026, גרסה 1:</b> המאגר הראשון: חמישה מקורות, חיפוש לפי מילים ולפי משמעות, קישור בין פסקי דין לסעיפי חוק, שש נקודות מבט ונתוני הרישום הרשמיים.</li></ul>`;
}

/* ================= hero: cadastral map, typewriter, did-you-know, video ================= */
/** a field of land parcels: lines of a block map, with parcels that light up as if being registered */
function heroParcels() {
  const cv = $("#net"); if (!cv) return;
  const g = cv.getContext("2d"), rnd = (s => () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6d2b79f5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296))(7);
  let W, H, cells, lit = new Map();
  const init = () => {
    const dpr = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const S = W < 700 ? 74 : 104, nx = Math.ceil(W / S) + 3, ny = Math.ceil(H / S) + 3, P = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) P.push([(i - 1) * S + (rnd() - .5) * S * .5 + j * 9, (j - 1) * S + (rnd() - .5) * S * .42 - i * 5]);
    cells = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = P[j * (nx + 1) + i], b = P[j * (nx + 1) + i + 1], c = P[(j + 1) * (nx + 1) + i + 1], d = P[(j + 1) * (nx + 1) + i], mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], r = rnd();
      if (r < .4) { const t = .35 + rnd() * .3, u = .35 + rnd() * .3, m = mix(a, b, t), n = mix(d, c, u); cells.push([a, m, n, d], [m, b, c, n]); }
      else if (r < .7) { const t = .35 + rnd() * .3, m = mix(a, d, t), n = mix(b, c, t); cells.push([a, b, n, m], [m, n, c, d]); }
      else cells.push([a, b, c, d]);
    }
  };
  const path = c => { g.beginPath(); c.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
  const paint = now => {
    g.clearRect(0, 0, W, H); g.lineWidth = 1; g.strokeStyle = "rgba(190,225,220,.17)";
    for (const c of cells) { path(c); g.stroke(); }
    for (const [k, t] of lit) {
      const a = (now - t.at) / t.dur; if (a > 1) { lit.delete(k); continue; }
      const e = Math.sin(Math.PI * Math.min(1, Math.max(0, a))); path(cells[k] || cells[0]);
      g.fillStyle = t.c; g.globalAlpha = .34 * e; g.fill(); g.globalAlpha = .9 * e; g.strokeStyle = t.c; g.lineWidth = 1.6; g.stroke(); g.globalAlpha = 1;
    }
  };
  const C = ["#f2a65a", "#a9e7cb", "#e08d52", "#7fd1e0"];
  init();
  if (reduce) { for (let i = 0; i < 9; i++) lit.set(Math.floor(rnd() * cells.length), {at: -500, dur: 1000, c: C[i % 4]}); paint(0); addEventListener("resize", () => { init(); paint(0); }); return; }
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (cv.clientWidth !== W) init(); }, 150); });
  let next = 0, seen = true;
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(cv);
  let lastT = 0;
  (function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden || !seen || now - lastT < 33) return; lastT = now;
    if (now > next) { next = now + 420; lit.set(Math.floor(Math.random() * cells.length), {at: now, dur: 3200 + Math.random() * 2400, c: C[Math.floor(Math.random() * 4)]}); }
    paint(now);
  })(0);
}
function typewriter() {
  const ta = $("#q"); let i = 0, c = 0, del = false;
  if (reduce) { ta.placeholder = "לדוגמה: " + EXAMPLES[0]; return; }
  (function tick() {
    if (ta.value || document.activeElement === ta) { ta.placeholder = "כתבו שאלה, שם, מספר תיק או גוש וחלקה"; setTimeout(tick, 1200); return; }
    const w = EXAMPLES[i]; c += del ? -1 : 1; ta.placeholder = "לדוגמה: " + w.slice(0, c);
    if (!del && c >= w.length) { del = true; setTimeout(tick, 2400); return; }
    if (del && c <= 0) { del = false; i = (i + 1) % EXAMPLES.length; }
    setTimeout(tick, del ? 18 : 48);
  })();
}
function hero() {
  $("#sources").innerHTML = Object.entries(SRC).filter(([k]) => STATS.by_source[k]).map(([k, s]) => `<button type="button" class="srcard s-${k}" data-srcf="${k}" aria-pressed="false">${icon(s.icon)}<b class="num">${nf(STATS.by_source[k])}</b><span>${s.label}</span><small>${s.sub}</small></button>`).join("");
  $("#suggest").innerHTML = EXAMPLES.slice(0, 4).map(e => `<button type="button" data-ask="${esc(e)}">${esc(e)}</button>`).join("");
}
let dykI = 0, dykTimer = null;
function dyk(step = 0) {
  const all = STATS.insights; dykI = (dykI + step + all.length) % all.length;
  const it = all[dykI];
  $("#dyk-body").innerHTML = `<span class="dyk-big">${esc(it.big)}</span>
    <div class="dyk-text">${esc(it.text)} ${it.f || it.doc || it.view ? `<button class="link" type="button" data-dyk="${dykI}">${it.view ? "לנתונים הרשמיים" : it.doc ? "לקריאה" : "למסמכים"}</button>` : ""}${it.note ? `<small>${esc(it.note)}</small>` : ""}</div>`;
  clearTimeout(dykTimer);
  if (!reduce && !dyk.held) dykTimer = setTimeout(() => dyk(1), 11000);
}
const toResults = () => $(".convo").scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"});
function applyDyk(it) {
  if (it.view) return setView(it.view, true, "#official");
  if (it.doc) return openDoc(it.doc);
  clearFilters(); $("#q").value = "";
  for (const [k, v] of Object.entries(it.f || {})) { if (k === "y") { state.y1 = state.y2 = v; syncYears(); } else state.f[k] = new Set(v); }
  search(); toResults();
}
const transcript = async (url, boxes) => {
  const vtt = await fetch(url + "?" + REL).then(r => r.ok ? r.text() : "").catch(() => "");
  const html = vtt.split(/\n\n+/).filter(b => /-->/.test(b)).map(b => `<p>${esc(b.split("\n").filter(l => !/-->|^\d+$/.test(l)).join(" "))}</p>`).join("");
  boxes.filter(Boolean).forEach(b => b.innerHTML = html);
};
function videos() {
  // transcripts load when their box is opened
  for (const d of $$("details[data-vtt]")) d.addEventListener("toggle", () => { const b = $("div", d); if (d.open && !b.childElementCount) transcript(d.dataset.vtt, [b]); });
  const all = $$("video");
  all.forEach(x => x.addEventListener("play", () => all.forEach(o => { if (o !== x && !o.paused && !o.muted) o.pause(); })));
  const bindPlay = (v, btn) => { if (!v || !btn) return; const sync = () => { btn.textContent = v.paused ? "ניגון" : "השהיה"; }; ["play", "pause", "ended"].forEach(e => v.addEventListener(e, sync)); btn.onclick = () => { btn.dataset.user = 1; v.paused ? v.play() : v.pause(); }; };
  bindPlay($("#how-video"), $("#how-play")); bindPlay($("#story-video"), $("#story-play"));
  const openHow = () => { if ($("#guide").open) $("#guide").close(); if (state.view !== "search") setView("search"); $("#howsearch").scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "center"}); $("#how-video").play().catch(() => {}); };
  $$("[data-howvid]").forEach(b => b.onclick = openHow);
  const sv = $("#story-video");      // the silent film plays by itself only while it is in view
  if (sv && !reduce && !saveData()) new IntersectionObserver(([e]) => { if ($("#story-play").dataset.user) return; e.isIntersecting ? sv.play().catch(() => {}) : sv.pause(); }, {threshold: .5}).observe(sv);
}
let revealObs = null;
function observeReveal() {
  if (reduce || !("IntersectionObserver" in window)) { $$(".reveal").forEach(e => e.classList.add("in")); return; }
  revealObs ??= new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); revealObs.unobserve(e.target); } }), {threshold: .08, rootMargin: "0px 0px 60px 0px"});
  $$(".reveal:not(.in)").forEach(e => revealObs.observe(e));
}

/* ================= URL state ================= */
/** the part of the address that is the search itself: this is also what a saved search keeps */
function searchHash() {
  const p = new URLSearchParams();
  if (state.q) p.set("q", state.q);
  if (state.mode !== "smart") p.set("mode", state.mode);
  for (const [k, s] of Object.entries(state.f)) if (s.size) p.set(k, [...s].join("|"));
  if (state.y1) p.set("y1", state.y1); if (state.y2) p.set("y2", state.y2);
  if (state.sort !== "rel") p.set("sort", state.sort);
  return p.toString();
}
/* A step the visitor chose (a search, a tab, a document) gets its own place in the browser's history, so "back" returns to the
   step before it. Changes inside a step (a filter, a move of the map) only update the address. */
let nav = false, docSteps = 0;
const goTo = (h, push) => window.history[push ? "pushState" : "replaceState"](push ? null : window.history.state, "", h ? "#" + h : location.pathname + location.search);
function writeHash(docId = $("#doc").open && docCur.doc ? docCur.doc.id : null) {
  const p = new URLSearchParams(searchHash());
  if (state.view !== "search") p.set("view", state.view);
  if (state.view === "insights" && state.persp !== "map") p.set("p", state.persp);
  if (state.view === "map" && MAP?.state()) p.set("m", MAP.state());
  if (state.view === "paths" && pathArg) p.set("c", pathArg);
  if (state.view === "procedures") { const x = procState(); if (x.pq) p.set("pq", x.pq); if (x.pane !== "map") p.set("pane", x.pane); if (x.s) p.set("s", x.s); }
  if (docId) p.set("doc", docId);
  const h = p.toString(), push = nav; nav = false;
  if (h === location.hash.slice(1)) return false;
  if (push) docSteps = docId ? docSteps + 1 : 0;
  goTo(h, push); return push;
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  $("#q").value = p.get("q") || "";
  setMode(p.get("mode") === "exact" ? "exact" : "smart", false);
  for (const k of Object.keys(state.f)) state.f[k] = new Set(p.get(k) ? p.get(k).split("|") : []);
  state.y1 = +p.get("y1") || null; state.y2 = +p.get("y2") || null; syncYears();
  $("#opt-sort").value = ["new", "old"].includes(p.get("sort")) ? p.get("sort") : "rel";
  state.persp = PERSPECTIVES.some(x => x.id === p.get("p")) ? p.get("p") : "map";
  procArgs = {pq: p.get("pq") || "", s: p.get("s"), pane: p.get("pane")};
  mapArgs = {m: p.get("m")};
  pathArg = p.get("c") || "";
  state.q = $("#q").value.trim(); state.sort = $("#opt-sort").value;
  return {view: p.get("view") || "search", doc: p.get("doc")};
}
function setMode(m, go = true) {
  state.mode = m;
  $$(".modes button").forEach(b => { const on = b.dataset.mode === m; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; });
  if (go && state.q) search();
}

/** back to a saved or a recent search, with its filters */
function restore(h) {
  setView("search", false); docSteps = 0;
  goTo(h, true); readHash(); search({calm: true}); toResults();
}
/* ================= events ================= */
function bind() {
  const ta = $("#q");
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
  ta.addEventListener("input", grow);
  const warm = () => { if (!saveData()) ensureIndex().catch(() => {}); };
  ta.addEventListener("focus", warm, {once: true});
  const submit = () => { nav = true; search(); toResults(); };
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  $("#qform").addEventListener("submit", e => { e.preventDefault(); submit(); });
  $$(".modes button").forEach(b => { b.onclick = () => setMode(b.dataset.mode); b.onkeydown = e => { if (/^Arrow/.test(e.key)) { e.preventDefault(); const o = $$(".modes button").find(x => x !== b); setMode(o.dataset.mode); o.focus(); } }; });
  const morphSync = () => { const on = ["#opt-prefix", "#opt-suffix", "#opt-derive"].some(x => $(x).checked); $("#morph-btn").classList.toggle("on", on); $("#morph-btn").setAttribute("aria-pressed", on); };
  ["#opt-prefix", "#opt-suffix", "#opt-derive", "#opt-substring", "#opt-fuzzy", "#opt-syn", "#opt-field", "#opt-sort"].forEach(s => $(s).addEventListener("change", () => { morphSync(); search(); }));
  $("#morph-btn").onclick = () => { const on = $("#morph-btn").getAttribute("aria-pressed") !== "true"; ["#opt-prefix", "#opt-suffix", "#opt-derive", "#opt-substring"].forEach(x => $(x).checked = on); morphSync(); if (state.q) search(); };
  $("#syntax-btn").onclick = () => $("#guide").showModal();
  $("#guide").addEventListener("click", e => {
    if (e.target.id === "guide" || e.target.closest("[data-close-guide]")) { $("#guide").close(); return; }
    const ex = e.target.closest("[data-gq]");
    if (ex) { $("#guide").close(); clearFilters(); $("#q").value = ex.dataset.gq; setMode(ex.dataset.gm || "smart", false); setView("search"); submit(); }
  });
  $("#open-filters").onclick = () => openDrawer(true);
  $("#drawer").addEventListener("click", e => { if (e.target.closest("[data-close-drawer]")) openDrawer(false); });
  $("#drawer").addEventListener("change", e => {
    const el = e.target;
    if (el.dataset.f) { const v = el.value, k = el.dataset.f; el.checked ? state.f[k].add(v) : state.f[k].delete(v); refilter(); }
    if (el.id === "y-from") { state.y1 = +el.value || null; refilter(); }
    if (el.id === "y-to") { state.y2 = +el.value || null; refilter(); }
  });
  $("#year-hist").addEventListener("click", e => {
    const y = +e.target.dataset.y; if (!y) return;
    if (state.y1 === y && state.y2 === y) state.y1 = state.y2 = null; else state.y1 = state.y2 = y;
    syncYears(); refilter();
  });
  $("#clear").onclick = () => { clearFilters(); refilter(); };
  $("#more").onclick = () => { const n = state.shown; state.shown += PAGE; renderList(); $$("#list .item h3 a")[n]?.focus({preventScroll: true}); };
  $("#export").onclick = () => { count("export"); exportCsv(); };
  const tools = $("#mp-opts"); tools.onclick = () => { const on = tools.getAttribute("aria-expanded") !== "true"; tools.setAttribute("aria-expanded", on); $("#mp-tools").classList.toggle("open", on); };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-better]"), k = e.target.closest(".skip");
    if (b) { $("#better").remove(); if (b.dataset.better === "1") { search({keepPage: true, calm: true}); toResults(); } }
    else if (k) { e.preventDefault(); const t = $(k.getAttribute("href")); t.tabIndex = -1; t.focus(); t.scrollIntoView({block: "start"}); }        // the address holds the search, so it is not replaced
    else if (e.target.closest("#turn,#list,#quick")) touched = state.q;
  });
  document.addEventListener("click", e => { if (e.target.closest("[data-pask]")) count("answer"); const a = e.target.closest("a[href^='https://www.gov.il']"); if (a) count("source"); });
  $("#dyk-prev").onclick = () => dyk(-1); $("#dyk-next").onclick = () => dyk(1);
  const hold = on => () => { dyk.held = on; clearTimeout(dykTimer); if (!on && !reduce) dykTimer = setTimeout(() => dyk(1), 6000); };
  for (const [e, v] of [["pointerenter", true], ["focusin", true], ["pointerleave", false], ["focusout", false]]) $(".dyk").addEventListener(e, hold(v));
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-open],[data-add],[data-rm],[data-q],[data-topic],[data-copy],[data-cite],[data-view],[data-ask],[data-dyk],[data-persp],[data-suggest],[data-exactonly],[data-nosyn],[data-srcf],[data-kind],[data-go],[data-keep],[data-forget],[data-sharesaved],[data-onmap],[data-docmap],[data-tofacts],[data-clear],[data-loadmodel],[data-path],[data-pathall],[data-count]");
    if (!el || e.metaKey || e.ctrlKey) return;
    const s = el.dataset;
    if (s.count) count(s.count);
    else if (s.path) openPath(s.path);
    else if (s.pathall) pathAll(s.pathall);
    else if (s.open) { e.preventDefault(); openDoc(s.open, true, !!s.similar, s.mark || ""); }
    else if (s.add) { state.f[s.add] = new Set([...state.f[s.add], s.v]); closeDoc(); if (s.add === "sec") { $("#q").value = ""; } setView("search"); nav = true; search(); toResults(); }
    else if (s.rm) { if (s.rm === "years") { state.y1 = state.y2 = null; syncYears(); } else state.f[s.rm].delete(s.v); refilter(); }
    else if (s.q) { $("#q").value = s.q; closeDoc(); setView("search"); submit(); }
    else if (s.topic) { clearFilters(); $("#q").value = ""; state.f.topic = new Set([s.topic]); setView("search"); nav = true; search(); toResults(); }
    else if (s.copy) { count("share"); copy(linkTo(s.copy), "הקישור הועתק"); }
    else if (s.cite) copy(citation(byId.get(s.cite)), "הציטוט הועתק");
    else if (s.view) { e.preventDefault(); closeDoc(); if (s.view === "procedures") procArgs = {s: s.psec, pq: s.pgo ? state.q : ""}; setView(s.view, true, s.anchor || null); }
    else if (s.nosyn) { $("#opt-syn").checked = s.nosyn === "0"; search({calm: true}); }
    else if (s.ask) { $("#q").value = s.ask; setMode("smart", false); submit(); }
    else if (s.go !== undefined) { e.preventDefault(); $("#mine").close(); restore(s.go); }
    else if (s.keep) { const o = store.get(...RECENT).find(x => x.h === s.keep); if (o) { store.set(...SAVED, [o, ...store.get(...SAVED)].slice(0, 50)); renderMine(); $("#mine-title").focus(); toast("החיפוש נשמר"); } }
    else if (s.forget) { const a = store.get(...SAVED); a.splice(+s.forget, 1); store.set(...SAVED, a); renderMine(); $("#mine-title").focus(); }
    else if (s.sharesaved) copy(location.origin + location.pathname + "#" + store.get(...SAVED)[+s.sharesaved].h, "הקישור לחיפוש הועתק");
    else if (s.kind !== undefined) { state.f.src = s.kind ? new Set([s.kind]) : new Set(); refilter(); }
    else if (s.onmap) { setView("map"); showMap().then(() => { $("#mq").value = `גוש ${s.onmap.replace("/", " חלקה ")}`; $("#mform").requestSubmit(); }); }
    else if (s.docmap) { const id = s.docmap; closeDoc(); if (!last.list.includes(D.indexOf(byId.get(id)))) { clearFilters(); $("#q").value = ""; search({calm: true}); } mapArgs = {at: id}; state.view === "map" ? showMap() : setView("map"); }
    else if (s.tofacts) $("#doc-side").scrollIntoView({behavior: reduce ? "auto" : "smooth"});
    else if (s.dyk) applyDyk(STATS.insights[+s.dyk]);
    else if (s.persp) { state.persp = s.persp; drawPerspective().then(() => $(`[data-persp="${s.persp}"]`)?.focus({preventScroll: true})); writeHash(); }
    else if (s.suggest) { $("#q").value = s.suggest; nav = true; search(); }
    else if (s.exactonly) setMode("exact");
    else if (s.clear) { clearFilters(); refilter(); }
    else if (s.loadmodel) ensureModel().then(() => search({keepPage: true, calm: true}));
    else if (s.srcf) { state.f.src = state.f.src.has(s.srcf) && state.f.src.size === 1 ? new Set() : new Set([s.srcf]); setView("search"); search(); toResults(); }
  });
  $("#doc-close").onclick = leaveDoc;
  $("#doc").addEventListener("cancel", e => { e.preventDefault(); leaveDoc(); });
  let ft; $("#find-in").addEventListener("input", e => { clearTimeout(ft); ft = setTimeout(() => findInDoc(e.target.value.trim()), 200); });
  $("#find-in").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } });
  $("#find-next").onclick = () => stepFind(1); $("#find-prev").onclick = () => stepFind(-1);
  $("#doc").addEventListener("close", () => {                            // only the document leaves the address; a new search writes its own
    const p = new URLSearchParams(location.hash.slice(1)); docCur.doc = null;
    if (p.has("doc")) { p.delete("doc"); goTo(p.toString(), false); }
  });
  $("#doc").addEventListener("click", e => { if (e.target.id === "doc") leaveDoc(); });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$("dialog[open]")) { e.preventDefault(); setView("search"); ta.focus(); }
    if (e.key === "Escape" && !$("#drawer").hidden) openDrawer(false);
    if (e.key === "Tab" && !$("#drawer").hidden) {                       // keep the focus inside the open drawer
      const f = $$("#drawer .panel button, #drawer .panel input, #drawer .panel select").filter(x => x.offsetParent), a = document.activeElement;
      if (e.shiftKey && (a === f[0] || a === $("#drawer .panel"))) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  addEventListener("hashchange", () => {
    const was = searchHash(), {view, doc} = readHash(); docSteps = doc ? Math.max(0, docSteps - 1) : 0;
    if (searchHash() !== was) search({calm: true});
    procArgs.came = true;
    if (view !== state.view || view === "procedures" || view === "paths" || (view === "map" && mapArgs.m && !$("#doc").open)) setView(view, false);
    if (!doc || !byId.has(doc)) closeDoc(); else if (docCur.doc?.id !== doc) openDoc(doc, false);
  });
  if (!CSS.supports("overflow-anchor: auto")) {                           // Safari: keep the place when the answer above the list changes its height
    let h = $("#turn").offsetHeight;
    new ResizeObserver(() => { const n = $("#turn").offsetHeight, d = n - h; h = n; if (d && $("#turn").getBoundingClientRect().bottom - d < 60) scrollBy({top: d, behavior: "instant"}); }).observe($("#turn"));
  }
  $("#save").onclick = toggleSave;
  $("#mine-btn").onclick = () => { renderMine(); $("#mine").showModal(); };
  $("#mine").addEventListener("click", e => { if (e.target.id === "mine" || e.target.closest("[data-close-mine]")) $("#mine").close(); });
  $("#to-map").onclick = () => setView("map");
}
function exportCsv() {
  const rows = [["מזהה", "סוג", "מספר תיק", "תאריך", "כותרת", "לשכה", "מפקח או מחליט", "יישוב", "תוצאה", "סוגיות", "נושא", "קישור למקור"]];
  for (const d of last.list) { const x = D[d]; rows.push([x.id, x.kind, x.case, x.date, x.title, x.office, x.decider, x.city, x.outcome, x.issues.join("; "), shortLabel(TOPICS[x.topic]?.label), x.url]); }
  const safe = v => { const s = String(v ?? "").replace(/"/g, '""'); return `"${/^[=+\-@]/.test(s) ? "'" + s : s}"`; };
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(safe).join(",")).join("\n")], {type: "text/csv"})); a.download = "tabu-search.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ================= boot ================= */
/** a link to a document that was since merged with its twin opens the twin */
async function openLinked(id) {
  if (!byId.has(id)) id = Object.entries(await ensureMore().catch(() => ({}))).find(([, m]) => m.aliases?.includes(id))?.[0];
  if (id) openDoc(id, false); else toast("המסמך שבקישור לא נמצא במאגר", 5000);
}
async function boot() {
  heroParcels();
  const site = json("site.json").catch(() => ({}));
  [D, TOPICS, STATS] = await Promise.all(["decisions.json", "topics.json", "stats.json"].map(json));
  const SITE = await site;
  if (SITE.examples?.length) EXAMPLES = SITE.examples;
  for (const d of D) { for (const k of ["title", "summary", "case", "date", "office", "decider", "city", "outcome", "who", "law"]) d[k] ??= ""; d.issues ??= []; d.laws ??= []; d.sec ??= []; byId.set(d.id, d); }
  CORE = D.filter(d => ruling(d) && d.topic !== undefined);
  ENG = new Engine(D);
  const ys = [...new Set(D.map(d => d.year).filter(Boolean))].sort(), o = `<option value="">—</option>` + ys.map(y => `<option>${y}</option>`).join("");
  $("#y-from").innerHTML = o; $("#y-to").innerHTML = o;
  hero(); typewriter(); bind(); initProcedures({REL, SEM, copy, reduce, sync: () => { if (state.view === "procedures") writeHash(); }, step: () => { if (state.view !== "procedures") return false; nav = true; return writeHash(); }, setView: v => { if (state.view === v) return false; procArgs = {}; setView(v); return true; }}); dyk(0); renderTopics(); videos();
  const typed = $("#q").value, {view, doc} = readHash(), early = window.tabuEarly; window.tabuReady = true;          // asked or pressed before the data was in (release.js)
  setView(view, false);
  renderMine();
  PATHS.home($("#situ-cards")).catch(() => { $("#situ").hidden = true; });
  if (doc) openLinked(doc);
  if (early?.form === "qform" && typed.trim()) $("#q").value = typed;
  const first = search();
  if (early?.view) setView(early.view); else if (early?.form === "pform") $("#pform").requestSubmit(); else if (early && state.q) toResults();
  if (!state.q && typed) $("#q").value = typed;                                    // still typing: the words stay in the box
  if (view === "search" && !doc && (state.q || nFilters())) $(".convo").scrollIntoView({behavior: "instant", block: "start"});      // a shared search opens at its answer
  await first;
}
boot().catch(e => {
  console.error(e); window.tabuReady = true;
  for (const f of ["#notice", "#p-answer"]) $(f).innerHTML = ""; for (const f of ["#qform", "#pform"]) $(f).addEventListener("submit", x => x.preventDefault());
  $("#list").innerHTML = `<li class="empty">הנתונים לא נטענו. רעננו את העמוד, ואם זה לא עוזר נסו שוב בעוד כמה דקות.</li>`;
});
