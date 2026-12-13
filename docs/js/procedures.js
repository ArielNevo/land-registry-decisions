/* The procedures tab: a question of principle → a prepared, cited answer and the sections that decide it; a map of the book; new directives; findings. */
import {Engine} from "./engine.js?v=4";
import {ProcSearch, Vectors, bestLine, differ} from "./procsearch.js?v=4";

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

let C = null, P = null, S = null, T = null, loading = null, run = 0, last = null, back = "";      // back: the visitor's own wording, when a prepared question was picked for it
const st = {q: "", s: null, pane: "map", f: {act: null, who: null, doc: null}, up: "open"};
const unit = id => S.U[S.ix.get(id)];
const name = u => u.n ? `סעיף ${u.n}` : `הוראה מ־${fmt(u.dt)}`;

/** c: {REL, SEM, copy, reduce, sync, setView} from main.js */
export function initProcedures(c) {
  C = c;
  const ta = $("#pq"), grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(200, ta.scrollHeight) + "px"; };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(ta.value); } });
  $("#pform").addEventListener("submit", e => { e.preventDefault(); back = ""; ask(ta.value); });
  $$("#p-tabs button").forEach((b, i, all) => {
    b.onclick = () => { st.pane = b.dataset.pane; pane(); C.sync(); };
    b.onkeydown = e => { const k = {ArrowLeft: 1, ArrowRight: -1}[e.key]; if (k) { const n = all[(i + k + all.length) % all.length]; n.focus(); n.click(); } };
  });
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-pask],[data-sec],[data-pf],[data-pup],[data-pact]"); if (!el || e.metaKey || e.ctrlKey) return;
    const d = el.dataset;
    if (d.pask) { e.preventDefault(); $("#pdoc").close(); C.setView("procedures"); back = el.classList.contains("p-mine") && last && !last.r.sure ? last.r.q : ""; ta.value = d.pask; grow(); ask(d.pask); }
    else if (d.sec) { e.preventDefault(); openSection(d.sec, d.quote); }
    else if (d.pf) pick(d.pf, d.v);
    else if (d.pup) { st.up = d.pup; renderUpdates(); $(`#p-pane [data-pup="${d.pup}"]`)?.focus({preventScroll: true}); }
    else if (d.pact) act(d.pact);
  });
  const dlg = $("#pdoc");
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-pclose]")) dlg.close(); });
  dlg.addEventListener("close", () => { st.s = null; C.sync(); });
}
function pick(k, v) {
  if ($("#pdoc").open) {                                  // a tag inside a section opens the map on that tag
    st.f = {act: null, who: null, doc: null, [k]: v};
    $("#pdoc").close(); st.pane = "map"; pane(); $("#p-tabs").scrollIntoView({block: "start"});
    return;
  }
  st.f[k] = st.f[k] === v ? null : v;
  renderMap();
  $(`#p-pane [data-pf="${k}"][data-v="${CSS.escape(v)}"]`)?.focus({preventScroll: true});
}
export const procState = () => ({pq: st.q, s: st.s, pane: st.pane});
export async function showProcedures({pq = "", s = null, pane: pn = null} = {}) {
  if (["map", "updates", "findings"].includes(pn)) st.pane = pn;
  try { await load(); } catch (e) { console.error(e); $("#p-pane").innerHTML = `<p class="notice">הנתונים של הנהלים לא נטענו. רעננו את העמוד ונסו שוב.</p>`; return; }
  pane();
  if (pq && pq !== st.q) { $("#pq").value = pq; await ask(pq, false); }
  if (s && S.ix.has(s)) openSection(s); else if ($("#pdoc").open) $("#pdoc").close();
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
let vecP = null;
/** the language model and the vectors of the sections; false when they cannot be loaded (the answer then rests on words alone) */
const semantic = onP => vecP ??= Promise.all([C.SEM.loadModel(onP), get("proc.vec", "arrayBuffer")])
  .then(([m, b]) => { if (!m) throw new Error("model"); S.vec = new Vectors(b); return true; })
  .catch(e => { console.warn(e); vecP = null; return false; });

/* ================= question → answer ================= */
async function ask(q, push = true) {
  q = q.trim().slice(0, 600); if (!q) { $("#pq").focus(); return; }
  const me = ++run, box = $("#p-answer");
  st.q = q; if (push) C.sync();
  box.innerHTML = `<div class="turn"><div class="bubble-user"><div>${esc(q)}</div></div><div class="answer"><div class="answer-head"><span class="orb" aria-hidden="true">✦</span><b id="p-wait">מחפשים בנהלים…</b></div><div class="typing" aria-hidden="true"><span></span><span></span><span></span></div></div></div>`;
  box.scrollIntoView({behavior: C.reduce ? "auto" : "smooth", block: "start"});
  try {
    await load();
    const sem = await semantic(p => { const w = $("#p-wait"); if (w && me === run) w.textContent = `מודל השפה נטען, פעם אחת בלבד: ${Math.round(p * 100)}%`; });
    const [r, t] = await Promise.all([S.ask(q, sem ? a => C.SEM.embed(a, "query: ") : null), texts()]);
    if (me !== run) return;
    last = {r, t}; box.innerHTML = answer(r, t);
    $("#p-live").textContent = r.sure ? "התשובה: " + bottom(P.qa[r.prepared[0].i], q) : r.prepared.length && r.level !== "weak" ? `נמצאו ${r.prepared.length} שאלות דומות שיש להן תשובה. בחרו אחת רק אם היא המקרה שלכם` : `נמצאו ${r.picks.length} סעיפים שעוסקים בשאלה`;
  } catch (e) { console.error(e); if (me === run) box.innerHTML = `<p class="notice">התשובה לא נטענה. נסו שוב בעוד רגע.</p>`; }
}

const flat = u => `<span class="pnum flat">${esc(u.n || fmt(u.dt))}</span>`;
const cite = c => { const u = unit(c.u); return `<blockquote><button type="button" class="pnum" data-sec="${c.u}" data-quote="${esc(c.q)}" aria-label="פתיחת ${esc(name(u))}">${esc(u.n || fmt(u.dt))}</button> <span>${esc(c.q)}</span></blockquote>`; };
const nums = cs => [...new Set(cs.map(c => c.u))].map(i => { const u = unit(i); return `<span class="pn">${esc(u.n || "הוראה " + fmt(u.dt))}</span>`; }).join(" ");
const step = p => `<li><p>${esc(p.t)}</p>${p.c?.length ? `<details class="q"><summary>לפי ${nums(p.c)}<span class="sr">, הצגת הציטוט</span></summary>${p.c.map(cite).join("")}</details>` : ""}</li>`;
const citedBy = x => new Set([...x.a, ...x.v].flatMap(p => p.c.map(c => c.u)));

/** "כן." answers the prepared wording; a visitor who asked it the other way round would read the opposite. The sentence after it stands on its own */
const bottom = (x, q) => q.trim() === x.q ? x.s : x.s.replace(/^(?:כן|לא)\.\s+(?=\S)/, "");
function prepared(x, q) {
  const used = citedBy(x);
  const fresh = [...new Set([...used].flatMap(u => unit(u)?.x || []))].filter(i => !used.has(i) && unit(i).fo === "בתוקף" && unit(i).ib !== "כן").slice(0, 4);
  return `<p class="p-short">${esc(bottom(x, q))}</p><ol class="p-steps">${x.a.map(step).join("")}</ol>`
    + (x.v.length ? `<div class="p-open"><h3>מה הנהלים משאירים פתוח</h3><ul>${x.v.map(step).join("")}</ul></div>` : "")
    + (fresh.length ? `<div class="p-new"><h3>הוראות חדשות שנוגעות לסעיפים האלה</h3><ul>${fresh.map(i => `<li><button type="button" class="link" data-sec="${i}">${esc(unit(i).t)}</button> <span class="muted small">${fmt(unit(i).dt)}</span></li>`).join("")}</ul></div>` : "");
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
  const d = differ(q, x.q), w = l => l.map(x => `<mark>${esc(x)}</mark>`).join(" … ");
  return `<li><p>${esc(x.q)}</p>${d ? `<p class="p-diff"><b>שימו לב להבדל.</b> ${d.mine.length ? `אצלכם: ${w(d.mine)}` : ""}${d.mine.length && d.theirs.length ? " · " : ""}${d.theirs.length ? `כאן: ${w(d.theirs)}` : ""}</p>` : ""}
    <button type="button" class="p-mine" data-pask="${esc(x.q)}">זה המקרה שלי, לתשובה<span class="sr">: ${esc(x.q)}</span></button></li>`;
}

function answer(r, t) {
  const best = r.sure ? P.qa[r.prepared[0].i] : null, near = r.prepared.slice(best ? 1 : 0).map(p => P.qa[p.i]);
  const aspects = [...new Set(r.tags.map(t => t.v))], used = best ? citedBy(best) : new Set(), weak = r.level === "weak";
  const rest = r.picks.filter(p => !used.has(S.U[p.i].id)).slice(0, best ? 4 : 8), choose = !best && near.length > 0 && !weak;
  const head = best ? "התשובה לפי הנהלים" : weak ? "לא נמצאה הוראה מפורשת" : choose ? "האם אחת מאלה היא השאלה שלכם?" : "אין תשובה מוכנה. אלה הסעיפים שעוסקים בזה";
  const many = aspects.length > 1 ? `<p>השאלה נוגעת בכמה עניינים: ${aspects.map(a => `<span class="chip">${esc(a)}</span>`).join(" ")}. כל סעיף למטה מסומן בעניין שהוא מכסה. צריך לקרוא אותם יחד.</p>` : "";
  let lead;
  if (best) lead = prepared(best, r.q);
  else if (weak) lead = `<p>לא מצאנו בנהלים סעיף שעונה ישירות על השאלה. למטה הסעיפים הקרובים ביותר, וייתכן שאינם עוסקים בזה. אפשר לנסח אותה אחרת, עם שם הפעולה ועם המסמך. אם גם כך אין תשובה, ייתכן שהנהלים שותקים בעניין, וצריך לפנות לרשם המקרקעין.</p>`;
  else if (choose) lead = `<p>לשאלות האלה יש תשובה מצוטטת. בנהלים פרט אחד שונה, כמו מי נפטר או מי חותם, יכול להפוך את התשובה. לכן בחרו שאלה רק אם היא מתארת בדיוק את המקרה שלכם. אם אף אחת לא מתאימה, קראו את הסעיפים שמתחתיהן.</p>`;
  else lead = many || `<p>קראו את הסעיפים שלמטה, מהקרוב ביותר לשאלה.</p>`;
  return `<div class="turn"><div class="bubble-user"><div>${esc(r.q)}</div></div>
    <div class="answer p-ans"><div class="answer-head"><span class="orb" aria-hidden="true">✦</span><h2>${head}</h2>${best ? `<span class="tag">${best.k === "complex" ? "כמה סעיפים יחד" : "שאלה ישירה"}</span>` : ""}</div>
    ${best && best.q !== r.q ? `<p class="p-asked">השאלה שנענתה: <b>${esc(best.q)}</b></p>` : ""}
    ${best && back ? `<p class="p-asked">שאלתם: ${esc(back)} <button type="button" class="link" data-pask="${esc(back)}">חזרה לשאלה שלי</button></p>` : ""}
    ${lead}
    ${choose ? `<div class="p-near pick"><ul>${near.map(x => offer(x, r.q)).join("")}</ul></div>${many}` : near.length ? `<div class="p-near"><h3>${best ? "שאלות קרובות" : "שאלות שיש להן תשובה, אולי בעניין אחר"}</h3><ul>${near.map(x => `<li><button type="button" class="link" data-pask="${esc(x.q)}">${esc(x.q)}</button></li>`).join("")}</ul></div>` : ""}
    ${r.doubt && !weak ? `<p class="notice">לא בטוח שיש בנהלים הוראה מפורשת על המקרה הזה. אם הסעיפים שלמטה לא עונים, צריך לפנות לרשם המקרקעין.</p>` : ""}
    <p class="extract-note">${best ? WARN : "השאלות והסעיפים נבחרו אוטומטית, לפי המילים ולפי המשמעות. ההסבר הקצר בכל סעיף נוסח בידי מודל שפה, ו״בלשון הנוהל״ הוא ציטוט."}${r.semantic ? "" : " מודל השפה לא נטען, ולכן החיפוש הוא לפי מילים בלבד."}</p>
    <div class="row-actions p-acts"><button type="button" data-pact="link">העתקת קישור</button><button type="button" data-pact="ai">העתקת השאלה והסעיפים לעוזר AI</button></div></div>
    ${rest.length ? `<h3 class="p-h">${best ? "עוד סעיפים שכדאי לקרוא" : "הסעיפים"}</h3><ul class="list">${rest.map(p => { const u = S.U[p.i]; return secItem(u, {line: bestLine(t[u.id] || "", r.q) || "", tags: p.tags}); }).join("")}</ul>` : ""}
    ${r.related.length ? `<h3 class="p-h">קשורים אליהם</h3><ul class="p-rel">${r.related.map(x => { const u = S.U[x.i]; return `<li><button type="button" class="link" data-sec="${u.id}">${flat(u)} ${esc(u.t)}</button></li>`; }).join("")}</ul>` : ""}</div>`;
}

function act(what) {
  if (what === "link") return C.copy(location.href, "הקישור הועתק");
  if (!last) return;
  const {r, t} = last, parts = []; let n = 0;
  const ids = [...new Set([...(r.sure ? citedBy(P.qa[r.prepared[0].i]) : []), ...r.picks.map(p => S.U[p.i].id)])];
  for (const id of ids) {
    const u = unit(id), x = (t[id] || "").slice(0, 5000);
    if (n + x.length > 24000) break;
    n += x.length; parts.push(`### ${name(u)}: ${u.t}\n${x}\n(${u.url})`);
  }
  C.copy(`ענה על השאלה רק לפי סעיפי נוהלי רישום המקרקעין שלמטה.\nציין ליד כל קביעה את מספר הסעיף. הבחן בין "חובה" ל"ניתן". אם הסעיפים סותרים זה את זה, לא ברורים או לא עונים על השאלה, כתוב זאת במפורש ואל תשלים מידע ממקור אחר.\n\nהשאלה: ${r.q}\n\n${parts.join("\n\n")}`, "הועתק. אל תוסיפו פרטים מזהים של תיק");
}

/* ================= a section ================= */
async function openSection(id, quote = "") {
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
  $("#pdoc-main").scrollTop = 0; $(".doc-body", dlg).scrollTop = 0; C.sync();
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
