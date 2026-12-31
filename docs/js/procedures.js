/* The procedures tab: a question of principle → a prepared, cited answer and the sections that decide it; a map of the book; new directives; findings. */
import {heavy} from "./heavy.js?v=12";
import {count as tally} from "./count.js?v=12";
import {Engine} from "./engine.js?v=12";
import {ProcSearch, Vectors, bestLine, differ, assumes} from "./procsearch.js?v=12";
import {CaseRules} from "./caserules.js?v=12";

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[c]));
const nf = n => Number(n || 0).toLocaleString("he-IL"), fmt = s => s ? s.split("-").reverse().join(".") : "";
const BOOK = "https://www.gov.il/he/pages/legal-info-1", NEWS = "https://www.gov.il/he/collectors/news?officeId=7f339ddd-6295-4025-8991-2c5a3ea2a76f";

/* the order of the map follows the employee's desk, not the statute book */
const GROUPS = [
  ["מעבירים זכות", ["מכר והעברת בעלות", "העברה ללא תמורה", "חכירה ושכירות", "ירושה", "הפקעה ומקרקעי ציבור"]],
  ["מבטיחים או מגבילים זכות", ["משכנתה", "הערת אזהרה", "הערות אחרות", "זיקת הנאה", "עיקול ושעבוד"]],
  ["משנים את הנכס", ["רישום בית משותף", "תיקון או ביטול צו בית משותף", "איחוד, חלוקה ופרצלציה"]],
  ["מתקנים את המרשם ומעיינים בו", ["תיקון טעות ועדכון פרטים", "חידוש רישום ורישום ראשון", "הסדר מקרקעין", "עיון, נסחים ומידע"]],
  ["חולקים על החלטה", ["סכסוך בבית משותף", "עררים ופניות"]],
];
const FACET = {act: "הפעולה", who: "הצדדים", doc: "המסמכים והאישורים"};
let EX = ["אחד המוכרים נפטר אחרי שחתם על ייפוי כוח בלתי חוזר. אפשר לרשום את המכר?", "קטין מקבל דירה במתנה מסבא. צריך אישור של בית משפט?", "אפשר לרשום מכר כשרשום עיקול על הנכס?", "חברה זרה קונה דירה. אילו מסמכים דורשים?"];
const WARN = "התשובה נוסחה מראש בידי מודל שפה שקרא את כל הנהלים. כל שלב נשען על ציטוט מילולי שאפשר לפתוח. היא לא נבדקה בידי עובדי הרשות ואינה הנחיה מחייבת. הקובע הוא הנוהל עצמו.";

let C = null, P = null, S = null, T = null, K = null, loading = null, run = 0, last = null, back = "";      // back: the visitor's own wording, when a prepared question was picked for it
const st = {q: "", s: null, pane: "map", f: {act: null, who: null, doc: null}, up: "open"};
const unit = id => S.U[S.ix.get(id)];
const name = u => u.n ? `סעיף ${u.n}` : `הוראה מ־${fmt(u.dt)}`;

/** c: {REL, SEM, copy, reduce, sync, step, setView} from main.js. step() gives a question or a section its own place in the browser's history */
let secSteps = 0, closing = false;                                         // how many sections were opened one from another, kept in the history entry itself: closing goes back over them
const shut = () => { secSteps = 0; $("#pdoc").close(); };                  // closed because the visitor goes on to something else
export function initProcedures(c) {
  C = c;
  const ta = $("#pq"), grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(200, ta.scrollHeight) + "px"; };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); back = ""; ask(ta.value); } });
  $("#pform").addEventListener("submit", e => { e.preventDefault(); back = ""; ask(ta.value); });
  $$("#p-tabs button").forEach((b, i, all) => {
    b.onclick = () => { st.pane = b.dataset.pane; pane(); C.sync(); };
    b.onkeydown = e => { const k = {ArrowLeft: 1, ArrowRight: -1}[e.key]; if (k) { const n = all[(i + k + all.length) % all.length]; n.focus(); n.click(); } };
  });
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-pask],[data-sec],[data-pf],[data-pup],[data-pact],[data-cop],[data-ccase]"); if (!el || e.metaKey || e.ctrlKey) return;
    const d = el.dataset;
    if (d.pask) { e.preventDefault(); shut(); const moved = C.setView("procedures"); back = el.classList.contains("p-mine") && last && !last.r.sure ? last.r.q : ""; ta.value = d.pask; grow(); ask(d.pask, moved ? "same" : true); }
    else if (d.sec) { e.preventDefault(); openSection(d.sec, d.quote, true); }
    else if (d.pf) pick(d.pf, d.v);
    else if (d.pup) { st.up = d.pup; renderUpdates(); $(`#p-pane [data-pup="${d.pup}"]`)?.focus({preventScroll: true}); }
    else if (d.pact) act(d.pact);
    else if (d.cop) fact("op", d.cop);
    else if (d.ccase) fact("case", d.ccase);
  });
  const dlg = $("#pdoc");
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-pclose]")) dlg.close(); });
  dlg.addEventListener("close", () => { const n = secSteps; secSteps = 0; st.s = null; if (n) { closing = true; window.history.go(-n); } else C.sync(); });
}
function pick(k, v) {
  if ($("#pdoc").open) {                                  // a tag inside a section opens the map on that tag
    st.f = {act: null, who: null, doc: null, [k]: v};
    shut(); st.pane = "map"; pane(); $("#p-tabs").scrollIntoView({block: "start"});
    return;
  }
  st.f[k] = st.f[k] === v ? null : v;
  renderMap();
  $(`#p-pane [data-pf="${k}"][data-v="${CSS.escape(v)}"]`)?.focus({preventScroll: true});
}
export const procState = () => ({pq: st.q, s: st.s, pane: st.pane});
export async function showProcedures({pq = "", s = null, pane: pn = null, came = false} = {}) {
  const left = closing; closing = false;
  if (["map", "updates", "findings"].includes(pn)) st.pane = pn; else if (came) st.pane = "map";
  if (came && !pq && st.q) { run++; st.q = ""; last = null; back = ""; $("#pq").value = ""; $("#p-answer").innerHTML = ""; }      // "back" to before the question
  try { await load(); } catch (e) { console.error(e); $("#p-pane").innerHTML = `<p class="notice">הנתונים של הנהלים לא נטענו. רעננו את העמוד ונסו שוב.</p>`; return; }
  pane();
  if (pq && pq !== st.q) { $("#pq").value = pq; ask(pq, false); C.sync(); }   // the question stays in the address, so that a reload keeps it
  if (left) s = null;
  secSteps = window.history.state?.sec || 0;
  if (s && S.ix.has(s)) { if (st.s !== s || !$("#pdoc").open) openSection(s); } else if ($("#pdoc").open) shut();
  if (left) C.sync();                                                      // the section came with a link: closing it returns to the page, not to the section
}

const get = (f, how) => fetch(`data/${f}?${C.REL}`).then(r => { if (!r.ok) throw new Error(f + " " + r.status); return r[how](); });
function load() {
  return loading ??= (async () => {
    const [p, ix] = await Promise.all([get("proc.json", "json"), get("proc-index.bin", "arrayBuffer")]);
    P = p;
    const E = new Engine(p.units.map(u => ({...u, title: u.t, summary: "", case: u.n || ""})));
    await E.open(ix);
    S = new ProcSearch(p.units, p.qa, E);
    if (p.examples?.length) EX = p.examples;
    $("#p-ex").innerHTML = EX.map(e => `<button type="button" data-pask="${esc(e)}">${esc(e)}</button>`).join("");
  })().catch(e => { loading = null; throw e; });
}
const texts = () => T ??= get("proc-text.json", "json").catch(e => { T = null; throw e; });
/** the single rules for checking a file; without them the rest of the answer still stands */
let rulesP = null;
const rules = () => rulesP ??= Promise.all([get("rules.json", "json"), get("rules.vec", "arrayBuffer")]).then(([d, v]) => K = new CaseRules(d, new Vectors(v))).catch(e => { console.warn(e); rulesP = null; return null; });
let vecP = null;
/** the language model and the vectors of the sections; false when they cannot be loaded (the answer then rests on words alone) */
const semantic = onP => vecP ??= Promise.all([C.SEM.loadModel(onP), heavy("data/proc.vec")])
  .then(([m, b]) => { if (!m) throw new Error("model"); S.vec = new Vectors(b); return true; })
  .catch(e => { console.warn(e); vecP = null; return false; });

/** for the search tab: up to three prepared questions close to this one, with their short answers. own: the visitor typed that very question */
export async function similar(q, embed) {
  await load();
  if (embed && !S.vec) S.vec = new Vectors(await heavy("data/proc.vec"));
  const r = await S.ask(q, embed);
  if (r.sure) return [{q: P.qa[r.prepared[0].i].q, s: P.qa[r.prepared[0].i].s, own: true}];
  return r.level === "weak" || r.doubt ? [] : r.prepared.slice(0, 3).map(p => ({q: P.qa[p.i].q, s: P.qa[p.i].s}));
}

/* ================= question → answer ================= */
async function ask(q, push = true) {
  q = q.trim().slice(0, 600); if (!q) { $("#pq").focus(); return; }
  const me = ++run, box = $("#p-answer");
  if (st.counted !== q) { st.counted = q; tally("proc"); }                 // that a question was asked, never what it says
  st.q = q; if (push === "same") C.sync(); else if (push) C.step();
  box.innerHTML = `<div class="turn"><div class="bubble-user"><div>${esc(q)}</div></div><div class="answer"><div class="answer-head"><span class="orb" aria-hidden="true">✦</span><b id="p-wait">מחפשים בנהלים…</b></div><div class="typing" aria-hidden="true"><span></span><span></span><span></span></div></div></div>`;
  box.scrollIntoView({behavior: C.reduce ? "auto" : "smooth", block: "start"});
  try {
    await load();
    const sem = await semantic(p => { const w = $("#p-wait"); if (w && me === run) w.textContent = `מודל השפה נטען, פעם אחת בלבד: ${Math.round(p * 100)}%`; });
    const embed = sem ? a => C.SEM.embed(a, "query: ") : null;
    const [r, t, kr] = await Promise.all([S.ask(q, embed), texts(), rules()]), k = kr && await kr.compose(q, embed, null, found(r));
    if (me !== run) return;
    last = {r, t, k, embed}; box.innerHTML = answer(r, t, k);
    $("#p-live").textContent = r.sure ? "התשובה: " + bottom(P.qa[r.prepared[0].i], q) : r.prepared.length && r.level !== "weak" ? `נמצאו ${r.prepared.length} שאלות דומות שיש להן תשובה. בחרו אחת רק אם היא המקרה שלכם` : `נמצאו ${r.picks.length} סעיפים שעוסקים בשאלה`;
  } catch (e) { console.error(e); if (me === run) box.innerHTML = `<p class="notice">התשובה לא נטענה. נסו שוב בעוד רגע.</p>`; }
}

const flat = u => `<span class="pnum flat">${esc(u.n || fmt(u.dt))}</span>`;
const cite = c => { const u = unit(c.u); return `<blockquote><button type="button" class="pnum" data-sec="${c.u}" data-quote="${esc(c.q)}" aria-label="פתיחת ${esc(name(u))}">${esc(u.n || fmt(u.dt))}</button> <span>${esc(c.q)}</span></blockquote>`; };
const nums = cs => [...new Set(cs.map(c => c.u))].map(i => { const u = unit(i); return `<span class="pn">${esc(u.n || "הוראה " + fmt(u.dt))}</span>`; }).join(" ");
const step = p => `<li><p>${esc(p.t)}</p>${p.c?.length ? `<details class="q"><summary>לפי ${nums(p.c)}<span class="sr">, הצגת הציטוט</span></summary>${p.c.map(cite).join("")}</details>` : ""}</li>`;
const citedBy = x => new Set([...x.a, ...x.v].flatMap(p => p.c.map(c => c.u)));

/** "כן." answers the prepared wording; a visitor who asked it the other way round would read the opposite. The sentence after it stands on its own */
const bottom = (x, q) => q.trim() === x.q ? x.s : x.s.replace(/^(?:כן|לא)(?:\.\s+(?=\S)|,\s+(?!אם|ייתכן|אבל|בתנא|רק|כל עוד|כש|בהגשה|בחלוקה))/, "");
function prepared(x, q) {
  const used = citedBy(x);
  const fresh = [...new Set([...used].flatMap(u => unit(u)?.x || []))].filter(i => !used.has(i) && unit(i).fo === "בתוקף" && unit(i).ib !== "כן").slice(0, 4);
  return `<p class="p-short">${esc(bottom(x, q))}</p><ol class="p-steps">${x.a.map(step).join("")}</ol>`
    + (x.v.length ? `<div class="p-open"><h3>מה הנהלים משאירים פתוח</h3><ul>${x.v.map(step).join("")}</ul></div>` : "")
    + (fresh.length ? `<div class="p-new"><h3>הוראות חדשות שנוגעות לסעיפים האלה</h3><p class="small muted">פורסמו אחרי הנוהל או לצידו, ועשויות לשנות אותו. כדאי לפתוח אותן לפני שפועלים.</p><ul>${fresh.map(i => `<li><button type="button" class="link" data-sec="${i}">${esc(unit(i).t)}</button> <span class="muted small">${fmt(unit(i).dt)}</span></li>`).join("")}</ul></div>` : "");
}

function secItem(u, {line = "", tags = [], why = ""} = {}) {
  const flags = (u.u ? `<span class="badge o-part">${u.u.length === 1 ? "נקודה לא ברורה" : u.u.length + " נקודות לא ברורות"}</span>` : "")
    + ((u.x || []).some(i => unit(i).fo === "בתוקף" && unit(i).ib !== "כן") ? `<span class="badge o-ok">יש הוראה חדשה</span>` : "")
    + (u.s === "pointer" ? `<span class="badge o-neutral">מפנה לסעיף אחר</span>` : "");
  return `<li class="item p-item"><div class="meta">${flat(u)}<span>${esc(u.n ? u.p[u.p.length - 1] || "" : u.ty || "")}</span>${flags}</div>
    <h3><a href="#view=procedures&amp;s=${u.id}" data-sec="${u.id}"${line ? ` data-quote="${esc(line.replace(/…$/, ""))}"` : ""}>${esc(u.t)}</a></h3>
    ${u.g ? `<p class="p-gist">${esc(u.g)}</p>` : ""}${line ? `<p class="p-line"><b>בלשון הנוהל:</b> ${esc(line)}</p>` : ""}
    ${tags.length || why ? `<div class="chips">${tags.map(t => `<span class="chip">${esc(t)}</span>`).join("")}${why ? `<span class="chip">${esc(why)}</span>` : ""}</div>` : ""}</li>`;
}

/** a prepared question the visitor may have meant. Its bottom line is not shown here: with one fact changed it would be the wrong answer */
function offer(x, q) {
  const d = differ(q, x.q), only = d ? [] : assumes(q, x), w = l => l.map(x => `<mark>${esc(x)}</mark>`).join(" … ");
  return `<li><p>${esc(x.q)}</p>${d ? `<p class="p-diff"><b>שימו לב להבדל.</b> ${d.mine.length ? `אצלכם: ${w(d.mine)}` : ""}${d.mine.length && d.theirs.length ? " · " : ""}${d.theirs.length ? `כאן: ${w(d.theirs)}` : ""}</p>` : only.length ? `<p class="p-diff">מתאים רק אם מדובר ב${only.length > 1 ? "כל אלה: " : ""}${only.map(o => `<mark>${esc(o)}</mark>`).join(", ")}</p>` : ""}
    <button type="button" class="p-mine" data-pask="${esc(x.q)}">זה המקרה שלי, לתשובה<span class="sr">: ${esc(x.q)}</span></button></li>`;
}

/* ---------- checking a file: the act and the circumstances as the question tells them, and every single rule that holds for them ---------- */
const FACTS = [
  ["מי הצדדים", ["המעביר נפטר", "המקבל נפטר", "קטין או חסוי", "חברה", "תאגיד זר", "שותפות", "עמותה", "אגודה שיתופית", "רשות מקומית", "המדינה, רמ\"י או רשות הפיתוח", "קק\"ל או הימנותא", "עמידר, עמיגור או הסוכנות", "גוף כנסייתי", "הקדש או נאמנות", "אזרח או תושב חוץ", "יורשים", "מנהל עיזבון", "בני זוג", "חברה משכנת", "כונס נכסים", "מפרק או נאמן בחדלות פירעון", "נפקד או האפוטרופוס הכללי", "בנק או מוסד פיננסי", "מלווה פרטי", "בעל זכות שלא מאותר"]],
  ["מה הוגש ואיך", ["שטר שאומת מזמן", "תיקון או טעות בשטר", "מסמך או חתימה מחו\"ל", "מסמך בשפה זרה", "הגשה מקוונת", "חתימה אלקטרונית", "ייפוי כוח", "ייפוי כוח בלתי חוזר", "אין מסמך מקור", "פסק דין או צו", "בית דין דתי", "צו או החלטה מחו\"ל", "צוואה", "צו ירושה", "חסרה הסכמה או יש התנגדות"]],
  ["מה רשום על הנכס", ["רשומה משכנתה", "רשומה הערת אזהרה", "רשום עיקול", "רשומה הערה תכנונית או צו הריסה", "חכירה רשומה", "זיקת הנאה רשומה"]],
  ["הנכס והעסקה", ["בית משותף", "קרקע לא מוסדרת", "מושע או שותפים", "קרקע חקלאית", "מקרקעי ייעוד או ציבור", "ללא תמורה", "בין קרובי משפחה", "שרשרת עסקאות", "חלק מהנכס", "הרחבה או בנייה נוספת", "תמ\"א 38 או פינוי בינוי", "איחוד וחלוקה לפי תכנית", "פרויקט גדול"]],
];
const tog = (attr, v, on) => `<button type="button" class="p-pick" data-${attr}="${esc(v)}" aria-pressed="${on}">${esc(v)}</button>`;
const ruleItem = ({r}) => `<li><p><span class="p-kind k-${K.kinds.indexOf(r.kind)}">${esc(r.kind)}</span> ${esc(r.t)}</p>${r.need ? `<p class="p-need">רק אם: ${esc(r.need)}</p>` : ""}<details class="q"><summary>לפי ${nums(r.c)}<span class="sr">, הצגת הציטוט</span></summary>${r.c.map(cite).join("")}</details></li>`;
/** the closest rules first; the rest one click away, so that a long file can still be read on a phone */
const ruleList = l => { const n = l.length > 5 ? 4 : l.length, ul = x => `<ul class="p-rules">${x.map(ruleItem).join("")}</ul>`; return ul(l.slice(0, n)) + (n < l.length ? `<details class="p-add p-rest"><summary>עוד ${l.length - n} כללים</summary>${ul(l.slice(n))}</details>` : ""); };
/** the sections most of the list rests on, each with its other rules: what decides a file often stands beside the rule that was found */
function besides(k) {
  const on = new Set([...k.groups.flatMap(g => g.rules), ...k.near].map(x => x.r)), n = new Map();
  for (const g of k.groups) for (const x of g.rules) for (const u of new Set(x.r.c.map(c => c.u))) n.set(u, (n.get(u) || 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1]), out = [], used = new Set();
  for (const [u] of top) {
    const l = K.R.filter(r => !on.has(r) && !used.has(r) && r.c.some(c => c.u === u)); if (!l.length) continue;
    l.forEach(r => used.add(r)); out.push(l.length > 20 ? `<p class="p-add"><button type="button" class="link" data-sec="${u}">${flat(unit(u))} ${esc(unit(u).t)}: פתיחת הסעיף המלא</button></p>` : `<details class="p-add p-rest"><summary>${flat(unit(u))} ${esc(unit(u).t)} (${l.length === 1 ? "עוד כלל אחד" : `עוד ${l.length} כללים`})</summary><ul class="p-rules">${l.map(r => ruleItem({r})).join("")}</ul></details>`);
    if (out.length === 5) break;
  }
  return out.length ? `<div class="p-near p-more"><h3>עוד באותם סעיפים</h3><p class="small muted">כללים שלא זיהינו כקשורים למקרה. כדאי לעבור עליהם לפני שמסיקים שהנהלים לא קובעים משהו.</p>${out.join("")}</div>` : "";
}
function caseCard(k) {
  const n = k.groups.reduce((a, g) => a + g.rules.length, 0), own = k.groups.filter(g => g.title), act = k.groups.filter(g => !g.title);
  const more = (attr, all, have) => all.filter(v => !have.includes(v)).map(v => tog(attr, v, false)).join("");
  return `<section class="p-case" id="p-case" aria-labelledby="p-case-h"><h3 id="p-case-h">בדיקת התיק</h3>
    <p class="p-intro">כך הבנו את המקרה. אפשר להסיר פרט בלחיצה או להוסיף פרט שחסר. הרשימה חלקית: פרט שלא מופיע בה אולי מוסדר בנהלים.</p>
    <div class="p-facts"><div><b>הפעולה</b><div class="p-picks">${k.op.map(v => tog("cop", v, true)).join("") || `<span class="muted small">לא זוהתה. כדאי לבחור אחת</span>`}</div></div>
      <div><b>הנסיבות</b><div class="p-picks">${k.case.map(v => tog("ccase", v, true)).join("") || `<span class="muted small">לא זוהו נסיבות מיוחדות</span>`}</div></div></div>
    <details class="p-add"${k.open ? " open" : ""}><summary>הוספת פעולה או פרט</summary><h4>הפעולה</h4><div class="p-picks">${more("cop", K.ops, k.op)}</div>${FACTS.map(([h, l]) => `<h4>${h}</h4><div class="p-picks">${more("ccase", l, k.case)}</div>`).join("")}</details>
    <p class="p-toai"><button type="button" data-pact="ai">העתקת התיק לעוזר AI</button> <span class="small muted">מעתיק את השאלה, את הכללים ואת נוסח הסעיפים, להדבקה בעוזר שמותר לכם להשתמש בו. בלי שמות ומספרים מזהים.</span></p>
    <p class="sr" role="status" id="p-case-live">${n} כללים</p>
    ${[...own, ...act].map(g => `<h4 class="p-because">${g.title ? "בגלל: " + esc(g.title) : own.length ? "לפעולה עצמה, בלי קשר לנסיבות" : "הכללים לפעולה הזו"}</h4>${ruleList(g.rules)}`).join("") || `<p>לא נמצאו כללים לצירוף הזה.</p>`}
    ${k.near.length ? `<div class="p-near"><h3>חל רק אם יש בתיק גם את זה</h3><ul>${k.near.map(x => `<li><p>${esc(x.r.t)}</p>${x.lacks.filter(l => K.cases.includes(l)).map(l => `<button type="button" class="link" data-ccase="${esc(l)}">יש אצלי: ${esc(l)}</button>`).join(" ")}${!x.act ? `<span class="small muted">כלל של פעולה אחרת: ${esc(x.r.op.join(", "))}</span>` : ""} <span class="small muted">לפי ${nums(x.r.c)}</span></li>`).join("")}</ul></div>` : ""}
    ${besides(k)}
    <p class="extract-note">כל כלל נוסח בידי מודל שפה מתוך הסעיף שמצוטט לידו. הרשימה עוזרת לא לשכוח, ואינה תחליף לקריאת הסעיפים. אם אף כלל לא מדבר על פרט שחשוב בתיק שלכם, אל תסיקו ממנו תשובה: חפשו את הסעיף או שאלו את הרשם.</p></section>`;
}
const found = r => [...new Set([...r.picks.map(p => S.U[p.i].id), ...(r.level === "weak" ? [] : r.prepared.slice(0, 2).flatMap(p => [...citedBy(P.qa[p.i])]))])];
/** the visitor corrects what was understood */
async function fact(k, v) {
  if (!last?.k) return;
  const now = {op: last.k.op, case: last.k.case}, me = run, add = !now[k].includes(v);
  now[k] = add ? [...now[k], v] : now[k].filter(x => x !== v);
  const open = $("#p-case .p-add")?.open, next = await K.compose(last.r.q, last.embed, now, found(last.r)); if (me !== run) return;
  last.k = {...next, open}; $("#p-case").outerHTML = caseCard(last.k);
  ((add || open) && $(`#p-case [data-c${k}="${CSS.escape(v)}"]`) || $("#p-case summary"))?.focus({preventScroll: true});   // a removed fact sits in the closed list
}

function answer(r, t, k = null) {
  const best = r.sure ? P.qa[r.prepared[0].i] : null, near = r.prepared.slice(best ? 1 : 0).map(p => P.qa[p.i]);
  const aspects = [...new Set(r.tags.map(t => t.v))], used = best ? citedBy(best) : new Set(), weak = r.level === "weak";
  const rest = r.picks.filter(p => !used.has(S.U[p.i].id)).slice(0, best ? 4 : 8), choose = !best && near.length > 0 && !weak, file = !!k && !best && !weak && k.case.length > 1;      // several circumstances: the file check comes first
  const head = best ? "התשובה לפי הנהלים" : weak ? "לא נמצאה הוראה מפורשת" : file ? "כך בודקים תיק כזה לפי הנהלים" : choose ? "האם אחת מאלה היא השאלה שלכם?" : "אין תשובה מוכנה. אלה הסעיפים שעוסקים בזה";
  const many = aspects.length > 1 ? `<p>השאלה נוגעת בכמה עניינים: ${aspects.map(a => `<span class="chip">${esc(a)}</span>`).join(" ")}. כל סעיף למטה מסומן בעניין שהוא מכסה. צריך לקרוא אותם יחד.</p>` : "";
  let lead;
  if (best) lead = prepared(best, r.q);
  else if (weak) lead = `<p>לא מצאנו בנהלים סעיף שעונה ישירות על השאלה. למטה הסעיפים הקרובים ביותר, וייתכן שאינם עוסקים בזה. אפשר לנסח אותה אחרת, עם שם הפעולה ועם המסמך. אם גם כך אין תשובה, ייתכן שהנהלים שותקים בעניין, וצריך לפנות לרשם המקרקעין.</p>`;
  const pickHint = `<p>לשאלות האלה יש תשובה מצוטטת. בנהלים פרט אחד שונה, כמו מי נפטר או מי חותם, יכול להפוך את התשובה. לכן בחרו שאלה רק אם היא מתארת בדיוק את המקרה שלכם. אם אף אחת לא מתאימה, קראו את הסעיפים שמתחתיהן.</p>`;
  if (best || weak) ; else if (file) lead = `<p>אלה הכללים שחלים בגלל כל אחת מהנסיבות שכתבתם.${choose ? " בהמשך יש גם שאלות דומות עם תשובה מוכנה." : ""}</p>`;
  else if (choose) lead = pickHint;
  else lead = many || `<p>קראו את הסעיפים שלמטה, מהקרוב ביותר לשאלה.</p>`;
  return `<div class="turn"><div class="bubble-user"><div>${esc(r.q)}</div></div>
    <div class="answer p-ans"><div class="answer-head"><span class="orb" aria-hidden="true">✦</span><h2>${head}</h2>${best ? `<span class="tag">${best.k === "complex" ? "כמה סעיפים יחד" : "שאלה ישירה"}</span>` : ""}</div>
    ${best && best.q !== r.q ? `<p class="p-asked">השאלה שנענתה: <b>${esc(best.q)}</b></p>` : ""}
    ${best && back ? `<p class="p-asked">שאלתם: ${esc(back)} <button type="button" class="link" data-pask="${esc(back)}">חזרה לשאלה שלי</button></p>` : ""}
    ${lead}
    ${r.doubt && !weak ? `<p class="notice">לא בטוח שיש בנהלים הוראה מפורשת על המקרה הזה. אם הסעיפים שלמטה לא עונים, צריך לפנות לרשם המקרקעין.</p>` : ""}
    ${file ? caseCard(k) : ""}
    ${choose ? `${file ? `<h3 class="p-h">האם אחת מאלה היא השאלה שלכם?</h3>${pickHint}` : ""}<div class="p-near pick"><ul>${near.map(x => offer(x, r.q)).join("")}</ul></div>${many}` : near.length ? `<div class="p-near"><h3>${best ? "שאלות קרובות" : "שאלות שיש להן תשובה, אולי בעניין אחר"}</h3><ul>${near.map(x => `<li><button type="button" class="link" data-pask="${esc(x.q)}">${esc(x.q)}</button></li>`).join("")}</ul></div>` : ""}
    ${k && !weak && !file ? caseCard(k) : ""}
    <p class="extract-note">${best ? WARN : "השאלות והסעיפים נבחרו אוטומטית, לפי המילים ולפי המשמעות. ההסבר הקצר בכל סעיף נוסח בידי מודל שפה, ו״בלשון הנוהל״ הוא ציטוט."}${r.semantic ? "" : " מודל השפה לא נטען, ולכן החיפוש הוא לפי מילים בלבד."}</p>
    <div class="row-actions p-acts"><button type="button" data-pact="link">העתקת קישור</button><button type="button" data-pact="ai">העתקת השאלה והסעיפים לעוזר AI</button></div></div>
    ${rest.length ? `<h3 class="p-h">${best ? "עוד סעיפים שכדאי לקרוא" : "הסעיפים"}</h3><ul class="list">${rest.map(p => { const u = S.U[p.i]; return secItem(u, {line: bestLine(t[u.id] || "", r.q) || "", tags: p.tags}); }).join("")}</ul>` : ""}
    ${r.related.length ? `<h3 class="p-h">קשורים אליהם</h3><ul class="p-rel">${r.related.map(x => { const u = S.U[x.i]; return `<li><button type="button" class="link" data-sec="${u.id}">${flat(u)} ${esc(u.t)}</button></li>`; }).join("")}</ul>` : ""}</div>`;
}

/** what an assistant needs in order to answer from the procedures alone: the file, the rules that were found and the full text of their sections */
export function aiPack({r, t, k} = last) {
  const rules = k ? k.groups.flatMap(g => g.rules).sort((a, b) => b.s - a.s) : [], near = k ? k.near : [], of = l => l.flatMap(x => x.r.c.map(c => c.u));
  const ids = [...new Set([...(r.sure ? citedBy(P.qa[r.prepared[0].i]) : []), ...of(rules.slice(0, 12)), ...r.picks.map(p => S.U[p.i].id), ...of(rules), ...of(near), ...found(r)])], parts = [], full = new Set(); let n = 0;
  for (const id of ids) {
    const u = unit(id), x = (t[id] || "").slice(0, 6000); if (!x || n + x.length > 24000) continue;
    n += x.length; full.add(id); parts.push(`### ${name(u)}: ${u.t}\n${x}\n(${u.url})`);
  }
  /* a rule whose section did not fit still brings the words it rests on */
  const line = x => `- ${x.r.t}${x.r.need ? ` [רק אם: ${x.r.need}]` : ""} (${[...new Set(x.r.c.map(c => name(unit(c.u))))].join(", ")})${x.r.c.filter(c => !full.has(c.u)).map(c => `\n  לשון ${name(unit(c.u))}: "${c.q}"`).join("")}`;
  return `אתה עוזר לעובד בלשכת רישום מקרקעין. ענה על השאלה רק לפי סעיפי הנהלים שלמטה, בעברית פשוטה.

איך לעבוד:
1. פרק את השאלה לכל העניינים שבה: הפעולה, מי הצדדים, המסמכים, מה רשום על הנכס, מסים ואגרה. אל תדלג על אף עניין.
2. בכל עניין כתוב מה עושים, ובאיזה תנאי או חריג זה משתנה. ליד כל קביעה ציין מספר סעיף.
3. הבחן בין "חובה" ל"ניתן". אם הודעה מאוחרת משנה סעיף, ציין את שתיהן ולך לפי המאוחרת.
4. רשימת הכללים היא עזר שנוסח אוטומטית. אם כלל לא מתאים לעובדות, התעלם ממנו. אם הוא סותר את לשון הסעיף, הסעיף קובע.
5. מה שלא כתוב בסעיפים: כתוב "הנהלים שלפניי לא קובעים", בלי להשלים ממקור אחר.

השאלה: ${r.q}
${k && (k.op.length || k.case.length) ? `\nהפעולה: ${k.op.join(", ") || "לא זוהתה"}\nהנסיבות: ${k.case.join(", ") || "לא זוהו"}\n` : ""}${rules.length ? `\n## כללים שכנראה חלים\n${rules.map(line).join("\n")}\n` : ""}${near.length ? `\n## כללים שחלים רק אם יש בתיק עוד פרט\n${near.map(x => line(x) + (x.lacks.length ? ` [חסר: ${x.lacks.join(", ")}]` : "")).join("\n")}\n` : ""}
## הסעיפים

${parts.join("\n\n")}`;
}
function act(what) {
  if (what === "link") return C.copy(location.href, "הקישור הועתק");
  if (last) C.copy(aiPack(), "הועתק. אל תוסיפו פרטים מזהים של תיק");
}

/* ================= a section ================= */
async function openSection(id, quote = "", push = false) {
  await load(); const u = unit(id); if (!u) return;
  const dlg = $("#pdoc"); st.s = id;
  const li = (i, extra = "") => { const x = unit(i); return x ? `<li><button type="button" class="link" data-sec="${i}">${flat(x)} ${esc(x.t)}</button>${extra}</li>` : ""; };
  const sec = (h, ids, f) => ids.length ? `<h3>${h}</h3><ul class="p-rel">${ids.map(i => li(i, f ? f(i) : "")).join("")}</ul>` : "";
  const links = u.l.filter(([, h]) => !h.startsWith("#") && !h.startsWith("mailto"));
  $("#pdoc-meta").innerHTML = flat(u) + `<span>${esc(u.n ? u.p.join(" › ") : u.ty || "")}</span>` + (u.s === "cancelled" ? `<span class="badge o-bad">הסעיף בוטל</span>` : "") + (u.fo && u.fo !== "בתוקף" ? `<span class="badge o-bad">${esc(u.fo)}</span>` : "");
  $("#pdoc-title").textContent = u.t;
  $("#pdoc-acts").innerHTML = `<a class="main" href="${esc(u.url)}" target="_blank" rel="noopener">${u.n ? "הסעיף ב־gov.il" : "ההוראה ב־gov.il"}</a><button type="button" data-pact="link">העתקת קישור</button>`;
  $("#pdoc-main").innerHTML = (u.g ? `<div class="p-g"><b>בקצרה</b><p>${esc(u.g)}</p><span class="extract-note">נוסח בידי מודל שפה. הקובע הוא הטקסט שלמטה.</span></div>` : "")
    + (u.fn ? `<p class="notice">${esc(u.fn)}</p>` : "") + (u.bn ? `<p class="small muted">${esc(u.bn)}</p>` : "")
    + (u.u ? `<div class="p-open"><h3>מה לא ברור כאן</h3><ul>${u.u.map(step).join("")}</ul></div>` : "") + `<div id="pdoc-text" class="doc-text"><p class="muted">הטקסט נטען…</p></div>`;
  $("#pdoc-side").innerHTML = sec("הוראות חדשות שנוגעות לסעיף", u.x, i => ` <span class="small muted">${esc(unit(i).fo)}${unit(i).ib === "כן" ? ", שולבה בקובץ" : ""}</span>`)
    + sec("נוגעת לסעיפים", u.af || []) + sec("הסעיף מפנה אל", u.r) + sec("מפנים אליו", u.b) + sec("כדאי לקרוא יחד", u.see.filter(i => !u.r.includes(i) && !u.b.includes(i)))
    + (links.length ? `<h3>טפסים וקישורים</h3><ul class="p-rel">${links.map(([x, h, bad]) => `<li>${bad ? `${esc(x)} <span class="badge o-bad">הקישור ב־gov.il לא נפתח</span>` : `<a href="${esc(h)}" target="_blank" rel="noopener">${esc(x)}</a>`}</li>`).join("")}</ul>` : "")
    + ["act", "who", "doc"].filter(k => u[k].length).map(k => `<div class="taggroup"><b>${FACET[k]}</b><div class="chips">${u[k].map(v => `<button type="button" class="chip" data-pf="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>`).join("");
  if (!dlg.open) dlg.showModal();
  $("#pdoc-main").scrollTop = 0; $(".doc-body", dlg).scrollTop = 0; $(".doc-in", dlg).scrollTop = 0; if (!push) C.sync(); else if (C.step()) window.history.replaceState({sec: ++secSteps}, "");
  const t = (await texts().catch(() => ({})))[id]; if (st.s !== id) return;
  $("#pdoc-text").innerHTML = t ? mark(t, quote) : `<p class="muted">אין טקסט בסעיף הזה.</p>`;
  if (quote) $("#pdoc-text mark")?.scrollIntoView({block: "center"});
}
/** the text with the cited words marked; quotes, dashes and spaces may differ between the citation and the source */
function mark(t, quote) {
  const par = s => s.split("\n").filter(x => x.trim()).map(x => `<p>${x}</p>`).join("");
  if (!quote) return par(esc(t));
  const word = w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/["״]/g, "[\"״]").replace(/['׳]/g, "['׳]").replace(/[-–־]/g, "[-–־]");
  const m = t.match(new RegExp(quote.trim().split(/\s+/).map(word).join("\\s+")));
  if (!m) return par(esc(t));
  return par(esc(t.slice(0, m.index)) + m[0].split("\n").map(x => `<mark>${esc(x)}</mark>`).join("\n") + esc(t.slice(m.index + m[0].length)));
}

/* ================= map · updates · findings ================= */
function pane() {
  $$("#p-tabs button").forEach(b => { const on = b.dataset.pane === st.pane; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; if (on) $("#p-pane").setAttribute("aria-labelledby", b.id); });
  ({map: renderMap, updates: renderUpdates, findings: renderFindings})[st.pane]();
}
const KEYS = ["act", "who", "doc"];
const pass = (u, not) => KEYS.every(k => k === not || !st.f[k] || u[k].includes(st.f[k]));
function renderMap() {
  const all = S.U.filter(u => u.s === "valid" && (u.n || u.fo === "בתוקף") && KEYS.some(k => u[k].length));
  const count = k => { const m = {}; all.filter(u => pass(u, k)).forEach(u => u[k].forEach(v => m[v] = (m[v] || 0) + 1)); return m; };
  const N = {act: count("act"), who: count("who"), doc: count("doc")}, chosen = KEYS.map(k => st.f[k]).filter(Boolean), hit = all.filter(u => pass(u));
  const btn = (k, v) => `<button type="button" class="p-pick" data-pf="${k}" data-v="${esc(v)}" aria-pressed="${st.f[k] === v}"${N[k][v] || st.f[k] === v ? "" : " disabled"}>${esc(v)} <span class="num">${N[k][v] || 0}</span></button>`;
  const order = k => { const m = {}; all.forEach(u => u[k].forEach(v => m[v] = (m[v] || 0) + 1)); return Object.keys(m).sort((a, b) => m[b] - m[a]); };
  const list = !chosen.length ? `<p class="muted p-hint">בחרו פעולה, צד או מסמך כדי לראות את הסעיפים.</p>`
    : `<h3 class="p-h" role="status">${hit.length === 1 ? "סעיף אחד" : nf(hit.length) + " סעיפים"}: ${chosen.map(esc).join(" · ")}</h3><ul class="list p-cols">${hit.slice(0, 60).map(u => secItem(u)).join("")}</ul>`
      + (hit.length > 60 ? `<p class="muted">מוצגים 60 הראשונים. בחרו גם צדדים או מסמכים כדי לצמצם.</p>` : "");
  $("#p-pane").innerHTML = `<p class="p-intro">קובץ הנהלים מסודר לפי החוקים. מי שתיק מונח לפניו צריך סדר אחר: <b>איזו פעולה</b> מבקשים, <b>מי הצדדים</b> ו<b>אילו מסמכים</b> הוגשו. ברוב התיקים התשובה מורכבת משלושתם. בחרו אחד מכל שורה, או רק אחד.</p>
    <div class="p-map"><section><h3><i aria-hidden="true">1</i>מה מבקשים לעשות</h3><div class="p-groups">${GROUPS.map(([g, v]) => `<div><h4>${g}</h4>${v.map(x => btn("act", x)).join("")}</div>`).join("")}</div></section>
    <section><h3><i aria-hidden="true">2</i>מי הצדדים</h3><div class="p-picks">${order("who").map(x => btn("who", x)).join("")}</div></section>
    <section><h3><i aria-hidden="true">3</i>אילו מסמכים ואישורים</h3><div class="p-picks">${order("doc").map(x => btn("doc", x)).join("")}</div></section></div>${list}`;
}

const UP = {open: ["בתוקף, ולא נמצאו במלואן בקובץ", u => u.ty === "הוראת נוהל" && u.fo === "בתוקף" && u.ib !== "כן"], all: ["כל הוראות הנוהל", u => u.ty === "הוראת נוהל"], other: ["הודעות אחרות", u => u.ty !== "הוראת נוהל"]};
const INB = {"כן": ["o-ok", "נמצאת בקובץ"], "חלקית": ["o-part", "נמצאת בקובץ חלקית"], "לא": ["o-bad", "לא נמצאה בקובץ"]};
function renderUpdates() {
  const all = S.U.filter(u => u.dt).sort((a, b) => b.dt.localeCompare(a.dt)), list = all.filter(UP[st.up][1]);
  $("#p-pane").innerHTML = `<p class="p-intro">הרשות מפרסמת הוראות נוהל גם כ<a href="${NEWS}" target="_blank" rel="noopener">הודעות באתר</a>. מי שקורא רק את קובץ הנהלים עלול להחמיץ חלק מהן. כל הודעה הושוותה כאן לקובץ, כפי שעודכן ב־${fmt(P.facts.book_date)}. ההשוואה נעשתה בידי מודל שפה.</p>
    <div class="p-picks" role="group" aria-label="סינון ההוראות">${Object.entries(UP).map(([k, [l, f]]) => `<button type="button" class="p-pick" data-pup="${k}" aria-pressed="${st.up === k}">${l} <span class="num">${all.filter(f).length}</span></button>`).join("")}</div>
    <ul class="list p-ups">${list.map(u => `<li class="item p-item"><div class="meta"><span class="num">${fmt(u.dt)}</span><span>${esc(u.ty)}</span>${u.ty === "הוראת נוהל" && INB[u.ib] ? `<span class="badge ${INB[u.ib][0]}">${INB[u.ib][1]}</span>` : ""}${u.fo === "בתוקף" ? "" : `<span class="badge o-neutral">${esc(u.fo)}</span>`}</div>
      <h3><a href="#view=procedures&amp;s=${u.id}" data-sec="${u.id}">${esc(u.t)}</a></h3><p class="p-gist">${esc(u.g)}</p>
      ${u.af.length ? `<div class="chips"><span class="small muted">נוגעת לסעיפים</span>${u.af.slice(0, 8).filter(unit).map(i => `<button type="button" class="chip" data-sec="${i}" title="${esc(unit(i).t)}">${esc(unit(i).n || fmt(unit(i).dt))}</button>`).join("")}</div>` : ""}</li>`).join("")}</ul>`;
}

function renderFindings() {
  const F = P.facts, B = S.U.filter(u => u.n), real = B.filter(u => u.s !== "heading"), tops = B.filter(u => /^\d$/.test(u.n)), inCh = (u, t) => u.n.split(".")[0] === t.n;
  const hubs = [...real].sort((a, b) => b.b.length - a.b.length).slice(0, 6), unclear = real.filter(u => u.u), kind = real.filter(u => u.s === "pointer"), dead = real.filter(u => u.l.some(x => x[2])), app = real.filter(u => u.br?.length);
  const ref = u => `<button type="button" class="link" data-sec="${u.id}">${esc(u.n)}</button>`;
  const row = t => {
    const r = real.filter(u => inCh(u, t)), c = {}; r.forEach(u => u.act.forEach(a => c[a] = (c[a] || 0) + 1));
    const m = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return `<tr><th scope="row">${t.n}. ${esc(t.t)}</th><td class="num">${r.length}</td><td>${m.map(([a, n]) => `${esc(a)} (${n})`).join(" · ") || "רשימת קבצים"}</td></tr>`;
  };
  const inherit = tops.filter(t => real.some(u => inCh(u, t) && u.act.includes("ירושה"))).map(t => t.n);
  $("#p-pane").innerHTML = `<div class="pillars"><div><b class="num">${nf(F.sections)}</b><span>סעיפים בקובץ, מהם ${nf(F.cancelled)} מבוטלים ו־${nf(F.pointer)} שרק מפנים לסעיף אחר</span></div><div><b class="num">${nf(F.refs)}</b><span>הפניות מפורשות בין סעיפים. ${nf(F.sections - F.linked)} סעיפים עומדים לבדם, בלי הפניה מהם או אליהם</span></div><div><b class="num">${nf(F.unclear)}</b><span>סעיפים עם נקודה אחת לפחות שכדאי להבהיר</span></div><div><b class="num">${nf(F.not_in_book)}</b><span>הוראות נוהל בתוקף שלא נמצאו במלואן בקובץ</span></div></div>
    <h3 class="p-h">איך הקובץ בנוי</h3>
    <div class="tw"><table class="q p-tab"><thead><tr><th scope="col">פרק</th><th scope="col">סעיפים</th><th scope="col">הפעולות שבו</th></tr></thead><tbody>${tops.map(row).join("")}</tbody></table></div>
    <p class="p-intro">הפרקים הולכים לפי החיקוקים, ולכן פעולה אחת מפוזרת בכמה מהם. ירושה, למשל, מופיעה בפרקים ${inherit.join(", ")}. מי שמחפש לפי תוכן העניינים עלול להחמיץ את הסעיף המשלים.</p>
    <h3 class="p-h">סעיפי הציר</h3><p class="p-intro">הסעיפים שהכי הרבה סעיפים אחרים מפנים אליהם. כדאי להכיר אותם קודם.</p>
    <ul class="p-rel two">${hubs.map(u => `<li>${ref(u)} ${esc(u.t)} <span class="small muted">${u.b.length} הפניות</span></li>`).join("")}</ul>
    <h3 class="p-h">קישורים, מספור והפניות</h3>
    <ul class="p-find"><li><b>קישורים.</b> נבדקו ${nf(F.links)} קישורים. ${nf(F.dead)} לא נפתחים: ${dead.map(u => `בסעיף ${ref(u)}`).join(" ו")}.</li>
      <li><b>הפניות לנספחים.</b> סעיפים ${app.map(ref).join(", ")} מפנים לנספח שבוטל, או לנספח שהטקסט שלו לא מופיע בקובץ אלא כקובץ נפרד.</li>
      <li><b>מספור וכותרות.</b> שתי כותרות מסומנות באתר במספר של סעיף אחר: 2.4 מסומנת 4.2, ו־1.5.54 מסומן 1.1.54. קישור פנימי אליהן מגיע למקום אחר. בתוכן העניינים חסרה הכותרת של 4.3.2, ולכן הכותרות של 4.3.2 עד 4.3.4 מוזזות בסעיף אחד. כאן המספור והכותרות תוקנו.</li>
      <li><b>סעיפי הפניה.</b> ${kind.map(ref).join(", ")} אינם קובעים דבר בעצמם, ורק מפנים לסעיף אחר.</li></ul>
    <h3 class="p-h">נקודות שכדאי להבהיר</h3><p class="p-intro">מקומות שבהם קורא זהיר יהסס: סעיפים שלא מתיישבים זה עם זה, הוראה חדשה שהטקסט הישן לא עודכן לפיה, או תנאי שלא נאמר מה קורה כשהוא לא מתקיים. הרשימה הוכנה בקריאה של מודל שפה, וכל נקודה מצוטטת.</p>
    ${tops.map(t => [t, unclear.filter(u => inCh(u, t))]).filter(([, l]) => l.length).map(([t, l]) => `<details class="p-unc"><summary>${t.n}. ${esc(t.t)} <span class="num">${l.length}</span></summary><ul>${l.map(u => `<li><h4>${ref(u)} ${esc(u.t)}</h4><ul>${u.u.map(step).join("")}</ul></li>`).join("")}</ul></details>`).join("")}
    <p class="extract-note">נוסח הנהלים: <a href="${BOOK}" target="_blank" rel="noopener">gov.il</a>, מעודכן ל־${fmt(F.book_date)}.</p>`;
}
