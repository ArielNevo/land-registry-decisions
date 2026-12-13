/* Official activity figures of the registry (docs/data/official.json, built by scripts/05a_official_stats.py).
   Every number opens the report it was read from. One measure per chart, no double axes; time flows right to left. */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fmt = n => n == null ? "—" : Number(n).toLocaleString("he-IL");
const NS = "http://www.w3.org/2000/svg";
const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
// validated with the dataviz palette checker (light on #ffffff, dark on #181d31)
const CAT = () => dark() ? ["#6f7dff", "#e76624", "#00a888"] : ["#3a4cff", "#e0702a", "#00a888"];

let O = null, sel = 2023, measure = "actions", tipEl = null, open = () => {};

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
function txt(x, y, s, cls, parent, anchor = "middle") { const t = el("text", {x, y, class: cls, "text-anchor": anchor}, parent); t.textContent = s; return t; }
function tip(html, ev) {
  if (!tipEl) return;
  if (!html) { tipEl.hidden = true; return; }
  tipEl.innerHTML = html; tipEl.hidden = false;
  const r = tipEl.parentElement.getBoundingClientRect();
  tipEl.style.left = Math.min(Math.max(ev.clientX - r.left + 14, 8), r.width - tipEl.offsetWidth - 8) + "px";
  tipEl.style.top = (ev.clientY - r.top + 16) + "px";
}
const note = (k, y) => O.notes[k]?.[y] || "";
const report = id => O.reports[id];
const srcLine = (r, k) => r.src?.[k] ? `<div class="o-q"><span>${esc(report(r.src[k]).title)}${r.ev[k] === "image" ? " · נקרא מתרשים" : ""}</span></div>` : "";

/* yearly bars of one measure; a year with no published figure keeps its place and shows a dash */
function yearBars(holder, rows, key, label, color, onPick) {
  const W = holder.clientWidth || 760, H = 260, pl = 72, pr = 10, pt = 20, pb = 34;
  const vals = rows.map(r => r[key]).filter(v => v != null), top = Math.max(...vals), tick = niceStep(top), max = Math.max(top * 1.08, tick * Math.floor(top / tick) * 1.02);
  const step = (W - pl - pr) / rows.length, bw = Math.max(6, Math.min(26, step - 5)), every = step >= 34 ? 1 : step >= 18 ? 2 : 4;
  const s = el("svg", {viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "group", "aria-label": `${label} לפי שנה`});
  const y = v => pt + (H - pt - pb) * (1 - v / max);
  for (let v = 0; v <= max; v += tick) {
    el("line", {x1: pl, x2: W - pr, y1: y(v), y2: y(v), class: "o-grid"}, s);
    txt(pl - 6, y(v) + 4, fmt(Math.round(v)), "o-ax", s, "end");
  }
  const defs = el("defs", {}, s), pat = el("pattern", {id: "o-hatch", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)"}, defs);
  el("rect", {width: 6, height: 6, fill: color, opacity: .3}, pat); el("line", {x1: 0, y1: 0, x2: 0, y2: 6, stroke: color, "stroke-width": 3}, pat);
  rows.forEach((r, i) => {
    const cx = W - pr - (i + .5) * step, v = r[key], on = sel === r.year;
    const g = el("g", {class: "o-bar" + (on ? " on" : ""), tabindex: 0, role: "button", "aria-label": `${r.year}: ${v == null ? "לא פורסם" : fmt(v)}`, "aria-pressed": on}, s);
    el("rect", {x: cx - step / 2, y: pt, width: step, height: H - pt - pb, fill: "transparent"}, g);      // generous hit target
    if (v == null) txt(cx, H - pb - 6, "—", "o-na", g);
    else {
      const t = y(v), w = bw / 2, rad = Math.min(4, w);
      el("path", {d: `M${cx - w},${H - pb} V${t + rad} q0,-${rad} ${rad},-${rad} h${bw - 2 * rad} q${rad},0 ${rad},${rad} V${H - pb} Z`,
        fill: O.hatch[key]?.includes(r.year) ? "url(#o-hatch)" : color, class: "o-mark", style: `animation-delay:${i * 22}ms`}, g);
      const near = !on && rows.some((q, j) => q.year === sel && q[key] != null && Math.abs(j - i) * step < 52 && Math.abs(y(q[key]) - t) < 28);
      if (on || (v === top && !near)) {
        const lx = Math.min(W - 34, Math.max(pl + 24, cx));
        // the number sits above every bar it would otherwise cover
        const clear = Math.min(...rows.map((q, j) => q[key] != null && Math.abs(W - pr - (j + .5) * step - lx) < 27 + bw / 2 ? y(q[key]) : t));
        txt(lx, Math.max(12, clear - 6), fmt(v), "o-val", g).setAttribute("aria-hidden", "true");
      }
    }
    if ((rows.length - 1 - i) % every === 0 || on) txt(cx, H - pb + 16, r.year, "o-ax", g).setAttribute("aria-hidden", "true");
    const html = () => `<b>${r.year}</b><br>${label}: <b>${v == null ? "לא נמצא נתון בדוחות שפורסמו" : fmt(v)}</b>${note(key, r.year) ? `<br><span class="o-pt">${esc(note(key, r.year))}</span>` : ""}${srcLine(r, key)}`;
    g.addEventListener("mousemove", e => tip(html(), e));
    g.addEventListener("mouseleave", () => tip(null));
    g.addEventListener("click", () => onPick(r.year));
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(r.year); } });
  });
  el("line", {x1: pl, x2: W - pr, y1: H - pb, y2: H - pb, class: "o-base"}, s);
  holder.replaceChildren(s);
}

/* claims filed against rulings published, the same unit */
function niceStep(top) { const p = 10 ** Math.floor(Math.log10(top / 4)), f = top / 4 / p; return p * (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10); }
function publishedBars(holder, rows) {
  const W = holder.clientWidth || 520, H = 220, pl = 44, pr = 10, pt = 22, pb = 30, [c1, c2] = CAT();
  const max = Math.max(...rows.map(r => r.claims)) * 1.05, ticks = [0, 1000, 2000, 3000].filter(v => v < max), step = (W - pl - pr) / rows.length, bw = Math.min(54, step - 14);
  const s = el("svg", {viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "img", "aria-label": "תביעות שנפתחו אצל המפקחים לעומת פסקי דין שפורסמו, לפי שנה"});
  const y = v => pt + (H - pt - pb) * (1 - v / max);
  ticks.forEach(v => { el("line", {x1: pl, x2: W - pr, y1: y(v), y2: y(v), class: "o-grid"}, s); txt(pl - 6, y(v) + 4, fmt(v), "o-ax", s, "end"); });
  rows.forEach((r, i) => {
    const cx = W - pr - (i + .5) * step, g = el("g", {class: "o-bar"}, s);
    el("rect", {x: cx - step / 2, y: pt, width: step, height: H - pt - pb, fill: "transparent"}, g);
    el("rect", {x: cx - bw / 2, y: y(r.claims), width: bw, height: H - pb - y(r.claims), rx: 4, fill: c1, opacity: .28, class: "o-mark"}, g);
    el("rect", {x: cx - bw / 2 + 3, y: y(r.published), width: bw - 6, height: Math.max(2, H - pb - y(r.published)), rx: 3, fill: c2, class: "o-mark"}, g);
    txt(cx, y(r.claims) - 6, fmt(r.claims), "o-n", g); txt(cx, y(r.published) - 5, fmt(r.published), "o-val", g); txt(cx, H - pb + 16, r.year, "o-ax", g);
    g.addEventListener("mousemove", e => tip(`<b>${r.year}</b><br>תביעות שנפתחו: <b>${fmt(r.claims)}</b><br>פסקי דין והחלטות במאגר, לפי תאריך המסמך: <b>${fmt(r.published)}</b>${srcLine(r, "claims")}`, e));
    g.addEventListener("mouseleave", () => tip(null));
  });
  el("line", {x1: pl, x2: W - pr, y1: H - pb, y2: H - pb, class: "o-base"}, s);
  holder.replaceChildren(s);
}

function detail(box, y, go) {
  const r = O.years.find(x => x.year === y); if (!r) { box.innerHTML = ""; return; }
  const link = k => r.src[k] ? `<button type="button" class="o-src" data-orep="${esc(r.src[k])}" title="${esc(report(r.src[k]).title)}">לדוח</button>` : "";
  const kpi = (k, l, f = fmt) => r[k] == null ? "" : `<div class="o-kpi"><b class="num">${f(r[k])}</b><span>${l}</span>${link(k)}${note(k, y) ? `<small>${esc(note(k, y))}</small>` : ""}</div>`;
  box.innerHTML = `<div class="o-dhead"><h4 aria-level="3">${y} במספרים</h4></div><div class="o-kpis">${O.measures.map(([k, l]) => kpi(k, l)).join("")}${kpi("online_filing_pct", "מהערות האזהרה הוגשו מקוון", v => v + "%")}${kpi("extracts_online", "נסחים שהופקו באינטרנט")}${kpi("extracts_office", "נסחים שהופקו בלשכות")}${kpi("handling_days", "ימי טיפול בתיק רישום, בממוצע")}</div>`;
  box.querySelectorAll("[data-orep]").forEach(b => b.onclick = () => go(b.dataset.orep));
}

export async function renderOfficial(root, REL, opt = {}) {
  if (!O) O = await fetch("data/official.json?" + REL).then(r => r.json());
  open = opt.open || open;
  const rows = [], by = Object.fromEntries(O.years.map(r => [r.year, r]));
  for (let y = O.years[0].year; y <= O.years.at(-1).year; y++) rows.push(by[y] || {year: y, src: {}, ev: {}});
  const last = by[2023], first = by[2003], S = O.share, dig = O.years.filter(r => r.online_filing_pct), off = Object.entries(O.offices_2023), omax = off[0][1];
  const total = k => O.years.reduce((a, r) => a + (r[k] || 0), 0);
  root.innerHTML = `
    <div class="o-head">
      <span class="kicker">עשרים שנה של רישום</span>
      <h3 aria-level="2">מה קורה בטאבו בכל שנה</h3>
      <p>פסקי הדין מספרים על הסכסוכים. כדי לראות את המרשם עצמו קראנו את ${O.n_reports} דוחות הפעילות שהרשות פרסמה לשנים 2003–2023. ליד כל מספר אפשר לפתוח את הדוח שממנו הוא נלקח.</p>
    </div>
    <div class="o-tiles">
      <div class="o-tile"><b class="num">${fmt(last.actions)}</b><span>פעולות נרשמו במרשם ב־2023, לעומת ${fmt(first.actions)} ב־2003</span></div>
      <div class="o-tile"><b class="num">${fmt(last.warnings)}</b><span>הערות אזהרה נרשמו ב־2023</span></div>
      <div class="o-tile"><b class="num">${(total("sales") / 1e6).toFixed(1)} <small>מיליון</small></b><span>פעולות מכר נרשמו בשנים 2003–2023</span></div>
      <div class="o-tile hot"><b class="num">${S.pct}%</b><span>זה היחס בין פסקי הדין שפורסמו (${fmt(S.published)}) לתביעות שנפתחו (${fmt(S.claims)}) בשנים ${S.years[0]}–${S.years[1]}</span></div>
    </div>
    <div class="o-grid2">
      <div class="o-card o-main">
        <div class="o-tools" role="group" aria-label="מדד">${O.measures.map(([k, l]) => `<button type="button" aria-pressed="${k === measure}" class="${k === measure ? "on" : ""}" data-om="${k}">${l}</button>`).join("")}</div>
        <p class="o-def" id="o-def"></p>
        <div class="o-chart" id="o-years" style="min-height:260px"></div>
        <p class="o-foot">לחיצה על שנה מציגה את הפירוט שלה. מקף: לא נמצא נתון בדוחות שפורסמו. עמודה מקווקוות: הדוח ספר אחרת. הגדרות הספירה השתנו בין הדוחות, ולכן ההשוואה בין שנים רחוקות היא כללית.</p>
      </div>
      <div class="o-card o-detail" id="o-detail" aria-live="polite"></div>
    </div>
    <div class="o-grid3">
      <div class="o-card"><h4 aria-level="3">הלשכה עברה לאינטרנט</h4>
        <p class="o-foot">שיעור הבקשות להערת אזהרה שהוגשו באופן מקוון</p>
        <div class="o-rows">${dig.map(r => `<div class="o-crow"><span>${r.year}</span><i style="--w:${r.online_filing_pct}%"></i><b class="num">${r.online_filing_pct}%</b></div>`).join("")}</div>
        <p class="o-foot">גם הנסחים עברו למסך: ${fmt(last.extracts_online)} נסחים הופקו באינטרנט ב־2023, ורק ${fmt(last.extracts_office)} בלשכות.</p></div>
      <div class="o-card"><h4 aria-level="3">איפה מגישים תביעות למפקח</h4>
        <p class="o-foot">תביעות ובקשות שנפתחו ב־2023, לפי לשכה</p>
        <div class="o-rows">${off.map(([n, v]) => `<div class="o-crow"><span>${n}</span><i style="--w:${(100 * v / omax).toFixed(1)}%"></i><b class="num">${v}</b></div>`).join("")}</div></div>
      <div class="o-card"><h4 aria-level="3">כמה מהתביעות מגיעות לפרסום</h4>
        <div class="o-legend"><span><i style="background:${CAT()[0]};opacity:.4"></i>תביעות שנפתחו</span><span><i style="background:${CAT()[1]}"></i>פסקי דין והחלטות במאגר</span></div>
        <div class="o-chart" id="o-pub" style="min-height:220px"></div>
        <p class="o-foot">תיקים רבים מסתיימים בפשרה או במחיקה, ולא כל פסק דין מתפרסם. לכן השיעורים במאגר מתארים את מה שפורסם ולא את כלל התביעות. פסק דין יכול להתפרסם בשנה מאוחרת מזו שבה נפתח התיק.</p></div>
    </div>
    <details class="o-table"><summary>כל הנתונים בטבלה</summary>
      <div class="tbl-wrap"><table class="q"><thead><tr><th scope="col">שנה</th>${O.measures.map(([, l]) => `<th scope="col">${l}</th>`).join("")}<th scope="col">נסחים באינטרנט</th><th scope="col">ימי טיפול</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row">${r.year}</th>${[...O.measures.map(m => m[0]), "extracts_online", "handling_days"].map(k => `<td class="num">${r[k] == null ? "—" : `<button type="button" class="o-cell" data-orep="${esc(r.src[k])}"${note(k, r.year) ? ` title="${esc(note(k, r.year))}"` : ""}>${fmt(r[k])}${note(k, r.year) ? "*" : ""}</button>`}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <p class="o-foot">כוכבית: יש הערה על אופן הספירה, והיא מופיעה בריחוף ובפירוט השנתי. ${O.checked} מתוך ${O.checked + O.image} המספרים נמצאו בבדיקה אוטומטית בתוך טקסט הדוח שאליו הם מקושרים${O.image ? `, ו${O.image === 1 ? "מספר אחד נקרא" : "־" + O.image + " נקראו"} מתרשים שהוא תמונה` : ""}.</p>
    </details>`;
  tipEl = document.createElement("div"); tipEl.className = "tip o-tip"; tipEl.hidden = true; root.appendChild(tipEl);
  const go = id => open(id);
  const draw = () => {
    const [k, l, , def] = O.measures.find(m => m[0] === measure);
    root.querySelector("#o-def").textContent = def;
    yearBars(root.querySelector("#o-years"), rows, k, l, CAT()[0], y => { sel = y; draw(); });
    detail(root.querySelector("#o-detail"), sel, go);
  };
  const all = () => { draw(); publishedBars(root.querySelector("#o-pub"), rows.filter(r => r.year >= S.years[0] && r.claims)); };
  root.querySelectorAll("[data-om]").forEach(b => b.onclick = () => {
    measure = b.dataset.om;
    root.querySelectorAll("[data-om]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    draw();
  });
  root.querySelectorAll(".o-table [data-orep]").forEach(b => b.onclick = () => go(b.dataset.orep));
  all();
  let w = root.clientWidth;
  new ResizeObserver(() => { if (Math.abs(root.clientWidth - w) > 24 && root.clientWidth) { w = root.clientWidth; all(); } }).observe(root);
}
