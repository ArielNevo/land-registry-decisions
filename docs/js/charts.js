/* Six perspectives on the rulings. Each returns {insight, legend} HTML and draws into #viz-holder.
   ctx: {D (core rulings and appeals), ALL, TOPICS, G (graph.json), STATS, hits:Set(id)|null, open(id), filter(o), color(topic)} */
const NS = "http://www.w3.org/2000/svg";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[c]));
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const nf = n => Number(n).toLocaleString("he-IL");
export const JUST = new Set(["התקבלה", "התקבלה בחלקה"]);
export const DECIDED = new Set(["התקבלה", "התקבלה בחלקה", "נדחתה"]);
export const OUTCOMES = ["התקבלה", "התקבלה בחלקה", "נדחתה", "נמחקה או סולקה", "הסכמה או פשרה"];
export const OUT_COLOR = {"התקבלה": "#1f8a5b", "התקבלה בחלקה": "#b7791f", "נדחתה": "#c2452d", "נמחקה או סולקה": "#6d5bd0", "הסכמה או פשרה": "#1a86a0", "החלטת ביניים": "#8a6f4d", "לא זוהה": "#9097ab"};
const shortLabel = l => (l || "").split(" – ")[0];
const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ink = () => dark() ? "#e6e8f2" : "#14161a";
const grey = () => dark() ? "#a9b0c4" : "#5d616b";

export const PERSPECTIVES = [
  {id: "map", name: "מפת נושאים", sub: "דמיון בתוכן"},
  {id: "issues", name: "רשת סוגיות", sub: "מה מופיע יחד"},
  {id: "laws", name: "סעיפי החוק", sub: "מה מצטטים המפקחים"},
  {id: "heat", name: "סוגיה × תוצאה", sub: "איך זה נגמר"},
  {id: "time", name: "ציר זמן", sub: "נושאים לאורך השנים"},
  {id: "flow", name: "זרימה", sub: "לשכה ← נושא ← תוצאה"},
];

function svg(w, h, label) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.setAttribute("role", "group"); s.setAttribute("aria-label", label);
  return s;
}
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(parent, str, attrs) { const t = el("text", {direction: "rtl", "font-size": 13, fill: ink(), ...attrs}, parent); t.textContent = str; return t; }
function tipAt(tip, html, x, y, box) {
  tip.hidden = false; tip.innerHTML = html;
  const r = box.getBoundingClientRect();
  tip.style.left = Math.min(Math.max(8, x - r.left + 14), Math.max(8, r.width - 320)) + "px";
  tip.style.top = Math.min(y - r.top + 14, r.height - 80) + "px";
}
function act(g, label, fn) {
  g.setAttribute("tabindex", 0); g.setAttribute("role", "button"); g.setAttribute("aria-label", label); g.style.cursor = "pointer";
  g.addEventListener("click", fn);
  g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } });
}
const later = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
const count = (ds, get) => ds.reduce((m, d) => { for (const k of [get(d)].flat()) if (k !== undefined && k !== "") m[k] = (m[k] || 0) + 1; return m; }, {});

/* ---------------- 1. semantic map (canvas, zoom/pan) ---------------- */
let mapState = null;
function drawMap(ctx, holder, tip) {
  const {ALL, TOPICS, G, hits, color} = ctx;
  holder.innerHTML = `<canvas id="viz-canvas" role="img" aria-label="מפת נושאים: כל נקודה היא פסק דין או החלטה. רשימת הנושאים מופיעה לצד המפה"></canvas>`;
  const cv = holder.firstChild, box = cv.parentElement.parentElement;
  const st = mapState = {k: 1, x: 0, y: 0, focus: null, t0: performance.now(), dirty: true};
  const nodes = G.pos.map(([i, px, py]) => ({i, d: ALL[i], px, py}));
  const at = new Map(nodes.map(n => [n.i, n]));
  function frame(now) {
    if (mapState !== st || !cv.isConnected) return;
    const intro = reduce() ? 1 : Math.min(1, (now - st.t0) / 1100);
    if (!st.dirty && intro >= 1) { requestAnimationFrame(frame); return; }
    st.dirty = intro < 1;
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const e = 1 - Math.pow(1 - intro, 3);
    const pad = 46, sx = v => (pad + v * (W - 2 * pad) - W / 2) * st.k + W / 2 + st.x, sy = v => (pad + v * (H - 2 * pad) - H / 2) * st.k + H / 2 + st.y;
    for (const n of nodes) { n.sx = W / 2 + (sx(n.px) - W / 2) * e; n.sy = H / 2 + (sy(n.py) - H / 2) * e; }
    g.lineWidth = .6; g.strokeStyle = dark() ? "rgba(210,220,255,.10)" : "rgba(20,30,60,.07)";
    g.beginPath();
    for (const [a, b] of G.edges) { const A = at.get(a), B = at.get(b); if (A && B) { g.moveTo(A.sx, A.sy); g.lineTo(B.sx, B.sy); } }
    g.stroke();
    for (const n of nodes) {
      const on = (!hits || hits.has(n.d.id)) && (st.focus === null || n.d.topic === st.focus);
      g.globalAlpha = on ? .9 : .1;
      g.fillStyle = color(n.d.topic);
      g.beginPath(); g.arc(n.sx, n.sy, (hits && on ? 4.6 : 3.2) * Math.min(2, Math.sqrt(st.k)), 0, 7); g.fill();
      if (st.hover === n) { g.lineWidth = 2.5; g.strokeStyle = ink(); g.stroke(); }
    }
    g.globalAlpha = 1;
    g.font = "600 12.5px Heebo, sans-serif"; g.textAlign = "center"; g.direction = "rtl";
    const placed = [];
    for (const t of [...TOPICS].sort((a, b) => b.size - a.size)) {
      const c = G.centroids[t.id]; if (!c || (st.focus !== null && st.focus !== t.id)) continue;
      if (W < 520 && placed.length >= 6) break;                       // a phone has room for the six largest topics; the list below has them all
      const lab = shortLabel(t.label), w = g.measureText(lab).width + 16, x = Math.min(W - w / 2 - 4, Math.max(w / 2 + 4, sx(c[0])));
      let y = sy(c[1]);
      for (let k = 0; k < 8 && placed.some(p => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < 23); k++) y += 23 * (k % 2 ? -1 : 1) * (k + 1);
      placed.push({x, y, w});
      g.globalAlpha = .94 * e; g.fillStyle = dark() ? "#0f1220" : "#ffffff";
      g.beginPath(); g.roundRect(x - w / 2, y - 12, w, 22, 8); g.fill();
      g.fillStyle = color(t.id); g.fillRect(x + w / 2 - 4, y - 8, 3, 14);
      g.fillStyle = ink(); g.fillText(lab, x - 2, y + 4);
    }
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const near = ev => {
    const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = null, bd = 120;
    for (const n of nodes) { if (st.focus !== null && n.d.topic !== st.focus) continue; const d = (n.sx - x) ** 2 + (n.sy - y) ** 2; if (d < bd) { bd = d; best = n; } }
    return best;
  };
  let drag = null;
  cv.addEventListener("pointerdown", e => { drag = {x: e.clientX, y: e.clientY, ox: st.x, oy: st.y, moved: false}; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointermove", e => {
    if (drag) { st.x = drag.ox + e.clientX - drag.x; st.y = drag.oy + e.clientY - drag.y; if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) drag.moved = true; st.dirty = true; return; }
    const n = near(e); if (st.hover !== n) { st.hover = n; st.dirty = true; }
    if (!n) { tip.hidden = true; cv.style.cursor = "grab"; return; }
    cv.style.cursor = "pointer";
    tipAt(tip, `<b>${esc(n.d.title)}</b><br>${esc((n.d.date || "").split("-").reverse().join("."))} · ${esc(shortLabel(TOPICS[n.d.topic]?.label))}`, e.clientX, e.clientY, box);
  });
  cv.addEventListener("pointerup", e => { const was = drag; drag = null; if (was && !was.moved) { const n = near(e); if (n) ctx.open(n.d.id); } });
  cv.addEventListener("pointerleave", () => { tip.hidden = true; st.hover = null; st.dirty = true; });
  cv.addEventListener("wheel", e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, {passive: false});
  addEventListener("resize", () => { st.dirty = true; });
  function zoom(f) { const k = Math.min(8, Math.max(.7, st.k * f)), r = k / st.k; st.x *= r; st.y *= r; st.k = k; st.dirty = true; }
  ctx.tools([["+", "התקרבות", () => zoom(1.35)], ["−", "התרחקות", () => zoom(1 / 1.35)], ["⟲", "איפוס", () => { st.k = 1; st.x = st.y = 0; st.focus = null; ctx.relegend(); }]]);

  const counts = count(ctx.D, d => d.topic ?? "");
  const inHits = hits ? ctx.D.filter(d => hits.has(d.id)) : null;
  const big = [...TOPICS].sort((a, b) => b.size - a.size)[0];
  const insight = hits
    ? `<p>${nf(inHits.length)} פסקי הדין וההחלטות של החיפוש הנוכחי מתפזרים על <b>${new Set(inHits.map(d => d.topic)).size}</b> מתוך ${TOPICS.length} הנושאים.</p><p>נקודות קרובות הן מסמכים דומים בתוכן, גם כשהם מנוסחים במילים שונות.</p>`
    : `<p>הנושא הגדול ביותר: <b>${esc(shortLabel(big.label))}</b>, עם ${nf(big.size)} מסמכים.</p><p>נקודות קרובות הן מסמכים דומים בתוכן. כפתורי + ו־− מגדילים ומקטינים, גרירה מזיזה, ולחיצה על נקודה פותחת את המסמך.</p>`;
  const legend = `<h4 aria-level="2">נושאים (לחיצה ממקדת)</h4>` + [...TOPICS].sort((a, b) => b.size - a.size).map(t => `<button data-focus="${t.id}"><i style="background:${color(t.id)}"></i>${esc(shortLabel(t.label))}<span class="n">${counts[t.id] || 0}</span></button>`).join("");
  return {insight, legend, onLegend: id => { st.focus = st.focus === +id ? null : +id; st.dirty = true; return st.focus; }};
}

/* ---------------- 2. issue co-occurrence network (SVG) ---------------- */
function drawIssues(ctx, holder, tip) {
  const {G, D, hits} = ctx, net = G.issues, W = 960, H = 660, pad = 100;
  const sub = hits ? D.filter(d => hits.has(d.id)) : D, cnt = count(sub, d => d.issues);
  const s = svg(W, H, "רשת סוגיות: עיגול לכל סוגיה, קו בין סוגיות שמופיעות באותם מסמכים");
  const X = n => pad + n.x * (W - 2 * pad), Y = n => pad * .6 + n.y * (H - 1.4 * pad);
  const by = Object.fromEntries(net.nodes.map(n => [n.id, n])), maxw = Math.max(1, ...net.edges.map(e => e[2]));
  const maxn = Math.max(1, ...net.nodes.map(n => cnt[n.id] || 0));
  const gE = el("g", {}, s), gN = el("g", {}, s);
  const edges = net.edges.map(([a, b, w]) => {
    const A = by[a], B = by[b], mx = (X(A) + X(B)) / 2, my = (Y(A) + Y(B)) / 2 - 26;
    const p = el("path", {d: `M${X(A)},${Y(A)} Q${mx},${my} ${X(B)},${Y(B)}`, fill: "none", stroke: dark() ? "#7fb8c9" : "#0e6b63", "stroke-opacity": .12 + .5 * w / maxw, "stroke-width": 1 + 8 * w / maxw, "stroke-linecap": "round"}, gE);
    p.dataset.a = a; p.dataset.b = b; p.style.transition = "opacity .2s";
    return p;
  });
  net.nodes.forEach((n, i) => {
    const c0 = cnt[n.id] || 0, r = 7 + 30 * Math.sqrt(c0 / maxn);
    const g = el("g", {transform: `translate(${X(n)},${Y(n)})`}, gN);
    const c = el("circle", {r, fill: dark() ? "#e08d52" : "#c5773f", "fill-opacity": c0 ? .9 : .15, stroke: dark() ? "#181d31" : "#fff", "stroke-width": 3}, g);
    if (!reduce()) { c.style.transform = "scale(0)"; c.style.transition = `transform .7s ${.03 * i}s cubic-bezier(.34,1.4,.64,1)`; later(() => c.style.transform = "scale(1)"); }
    text(g, n.id, {y: r + 16, "text-anchor": "middle", "font-size": 13, "font-weight": 600, "paint-order": "stroke", stroke: dark() ? "#181d31" : "#fff", "stroke-width": 4});
    const enter = ev => {
      edges.forEach(p => { p.style.opacity = p.dataset.a === n.id || p.dataset.b === n.id ? 1 : .08; });
      if (ev) tipAt(tip, `<b>${esc(n.id)}</b><br>${nf(c0)} מסמכים${n.cls >= 15 ? ` · ${n.just}% מהתביעות שהוכרעו התקבלו, במלואן או בחלקן` : ""}`, ev.clientX, ev.clientY, holder.parentElement);
    };
    g.addEventListener("pointerenter", enter); g.addEventListener("focus", () => enter());
    const leave = () => { edges.forEach(p => p.style.opacity = 1); tip.hidden = true; };
    g.addEventListener("pointerleave", leave); g.addEventListener("blur", leave);
    act(g, `${n.id}: ${c0} מסמכים`, () => ctx.filter({issue: n.id}));
  });
  holder.replaceChildren(s);
  const top = [...net.edges].sort((a, b) => b[2] - a[2]).slice(0, 3);
  return {insight: `<p>הצמד השכיח ביותר: <b>${esc(top[0]?.[0])}</b> עם <b>${esc(top[0]?.[1])}</b>, ב־${nf(top[0]?.[2])} מסמכים.</p>${top.slice(1).map(e => `<p class="small">אחריו: ${esc(e[0])} עם ${esc(e[1])} (${nf(e[2])}).</p>`).join("")}`,
    legend: `<h4 aria-level="2">קריאת הרשת</h4><p class="small">גודל העיגול: מספר המסמכים${hits ? " בתוצאות הנוכחיות" : ""}. עובי הקו: בכמה מסמכים שתי הסוגיות מופיעות יחד. קווים דקים מאוד הושמטו. לחיצה על סוגיה מציגה את המסמכים שלה.</p>`};
}

/* ---------------- shared: horizontal bars, right to left ---------------- */
function bars(holder, rows, {W = 1000, label = 330, rowH = 34, aria, color, fmt = nf, click}) {
  const H = rows.length * rowH + 16, s = svg(W, H, aria), mx = Math.max(1, ...rows.map(r => r.n)), x0 = W - label;
  rows.forEach((r, i) => {
    const y = 8 + i * rowH, w = Math.max(3, (x0 - 70) * r.n / mx), g = el("g", {}, s);
    el("rect", {x: 0, y, width: W, height: rowH - 4, fill: "transparent"}, g);
    text(g, r.name.length > 46 ? r.name.slice(0, 45) + "…" : r.name, {x: W - 6, y: y + rowH / 2 + 3, "text-anchor": "start", "font-size": 13.5, "font-weight": 600});
    const b = el("rect", {x: x0 - w, y: y + 5, width: w, height: rowH - 14, rx: 5, fill: r.color || color}, g);
    if (!reduce()) { b.style.transformOrigin = `${x0}px 0`; b.style.transform = "scaleX(0)"; b.style.transition = `transform .7s ${.02 * i}s cubic-bezier(.2,.8,.2,1)`; later(() => b.style.transform = "scaleX(1)"); }
    text(g, fmt(r.n), {x: x0 - w - 8, y: y + rowH / 2 + 3, "text-anchor": "start", "font-size": 13, "font-family": "IBM Plex Mono, monospace", fill: grey()});
    if (click) act(g, `${r.name}: ${fmt(r.n)}`, () => click(r));
  });
  holder.replaceChildren(s);
}

/* ---------------- 3. most cited sections ---------------- */
function drawLaws(ctx, holder) {
  const {ALL, D, hits} = ctx, sub = hits ? D.filter(d => hits.has(d.id)) : D, c = count(sub, d => d.sec);
  const rows = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([i, n]) => {
    const L = ALL[+i], sh = (L.law || "").replace(/, (ה?תש|\d).*$/, "").replace(/ \(התוספת.*$/, "").replace("(חיזוק בתים משותפים מפני רעידות אדמה)", "(חיזוק)");
    return {i: +i, n, name: L.title.replace(L.law + ", ", "") + " · " + sh, law: sh, color: /^חוק המקרקעין$/.test(sh) ? "#0e6b63" : /תקנון/.test(sh) ? "#c5773f" : /חיזוק/.test(sh) ? "#2b6cb0" : "#8a7aa8"};
  });
  if (!rows.length) { holder.innerHTML = `<p class="empty">אין סעיפי חוק מזוהים בתוצאות הנוכחיות.</p>`; return {insight: "<p>אין נתונים להצגה.</p>", legend: ""}; }
  bars(holder, rows, {aria: "סעיפי החוק שמצוטטים במספר הרב ביותר של פסקי דין והחלטות", label: 430, click: r => ctx.open(ALL[r.i].id)});
  const withSec = sub.filter(d => d.sec.length).length;
  return {insight: `<p>הסעיף המצוטט ביותר: <b>${esc(rows[0].name)}</b>, ב־${nf(rows[0].n)} מסמכים.</p><p class="small">הציטוטים זוהו אוטומטית בטקסט של ${nf(withSec)} מסמכים. מסמך נספר פעם אחת לכל סעיף, גם אם הוא מזכיר אותו כמה פעמים.</p>`,
    legend: `<h4 aria-level="2">צבע: דבר החקיקה</h4><p class="small"><i class="sw" style="background:#0e6b63"></i> חוק המקרקעין<br><i class="sw" style="background:#c5773f"></i> התקנון המצוי<br><i class="sw" style="background:#2b6cb0"></i> חוק החיזוק<br><i class="sw" style="background:#8a7aa8"></i> חוקים ותקנות אחרים</p><p class="small">לחיצה פותחת את נוסח הסעיף, עם קישור לכל פסקי הדין שמצטטים אותו.</p>`};
}

/* ---------------- 4. issue × outcome ---------------- */
function drawHeat(ctx, holder, tip) {
  const {D, hits} = ctx, sub = (hits ? D.filter(d => hits.has(d.id)) : D).filter(d => OUTCOMES.includes(d.outcome));
  const names = Object.entries(count(sub, d => d.issues)).filter(([, n]) => n >= (hits ? 3 : 12)).sort((a, b) => b[1] - a[1]).slice(0, 18).map(x => x[0]);
  const W = 1000, label = 300, rowH = 32, top = 34, H = top + names.length * rowH + 10, s = svg(W, H, "לכל סוגיה: איך הסתיימו ההליכים"), x0 = W - label, bw = x0 - 20;
  [0, 25, 50, 75, 100].forEach(p => { const x = x0 - bw * p / 100; el("line", {x1: x, x2: x, y1: top - 8, y2: H - 8, stroke: grey(), "stroke-opacity": .25}, s); text(s, p + "%", {x, y: 16, "text-anchor": "middle", "font-size": 12, fill: grey()}); });
  const rows = names.map((name, i) => {
    const ds = sub.filter(d => d.issues.includes(name)), y = top + i * rowH, dec = ds.filter(d => DECIDED.has(d.outcome));
    text(s, `${name} (${ds.length})`, {x: W - 6, y: y + 19, "text-anchor": "start", "font-weight": 600});
    let x = x0;
    for (const o of OUTCOMES) {
      const n = ds.filter(d => d.outcome === o).length; if (!n) continue;
      const w = bw * n / ds.length, g = el("g", {}, s);
      el("rect", {x: x - w + 1, y: y + 3, width: Math.max(1, w - 2), height: rowH - 10, rx: 4, fill: OUT_COLOR[o]}, g);
      if (w > 44) text(g, Math.round(100 * n / ds.length) + "%", {x: x - w / 2, y: y + 19, "text-anchor": "middle", fill: "#fff", "font-size": 12, "font-weight": 600});
      act(g, `${name}, ${o}: ${n} מתוך ${ds.length}`, () => ctx.filter({issue: name, outcome: o}));
      g.addEventListener("pointerenter", ev => tipAt(tip, `<b>${esc(name)}</b><br>${esc(o)}: ${n} מתוך ${ds.length}`, ev.clientX, ev.clientY, holder.parentElement));
      g.addEventListener("pointerleave", () => tip.hidden = true);
      x -= w;
    }
    return {name, n: dec.length, just: pct(dec.filter(d => JUST.has(d.outcome)).length, dec.length)};
  });
  holder.replaceChildren(s);
  const rated = rows.filter(r => r.n >= (hits ? 6 : 20)).sort((a, b) => b.just - a.just);
  return {insight: (rated.length > 1 ? `<p>בסוגיה <b>${esc(rated[0].name)}</b> שיעור התביעות שהתקבלו, במלואן או בחלקן, הוא הגבוה ביותר: ${rated[0].just}% מאלה שהוכרעו. הנמוך ביותר: <b>${esc(rated[rated.length - 1].name)}</b>, ${rated[rated.length - 1].just}%.</p>` : "")
      + `<p class="small">מוצגים רק מסמכים שהתוצאה זוהתה בהם (${nf(sub.length)}). פסקי הדין שפורסמו אינם מדגם מייצג, ולכן אין להסיק מהשיעורים סיכוי של תביעה מסוימת.</p>`,
    legend: `<h4 aria-level="2">תוצאות</h4>` + OUTCOMES.map(o => `<button data-outcome="${esc(o)}"><i style="background:${OUT_COLOR[o]}"></i>${esc(o)}</button>`).join("") + `<p class="small muted">מסמך שעוסק בכמה סוגיות נספר בכל אחת מהן.</p>`};
}

/* ---------------- 5. topics along the years: bubble matrix ---------------- */
function drawTime(ctx, holder, tip) {
  const {D, TOPICS, hits, color} = ctx, sub = (hits ? D.filter(d => hits.has(d.id)) : D).filter(d => d.year && d.topic !== undefined);
  const all = D.filter(d => d.year).map(d => d.year), y0 = Math.min(...all), y9 = Math.max(...all), ny = y9 - y0 + 1;
  const rows = [...TOPICS].sort((a, b) => b.size - a.size), c = count(sub, d => d.topic + "|" + d.year), tot = count(sub, d => d.year), mx = Math.max(1, ...Object.values(c));
  const W = 1060, label = 250, rowH = 31, top = 92, H = top + rows.length * rowH + 14, s = svg(W, H, "מספר המסמכים בכל נושא ובכל שנה"), x0 = W - label, cw = (x0 - 14) / ny;
  const X = y => x0 - (y - y0 + .5) * cw, mt = Math.max(1, ...Object.values(tot));
  for (let y = y0; y <= y9; y++) {
    const h = 48 * (tot[y] || 0) / mt;
    el("rect", {x: X(y) - cw * .34, y: 56 - h, width: cw * .68, height: h, rx: 2, fill: dark() ? "#7fb8c9" : "#0e6b63", "fill-opacity": .8}, s);
    if (ny < 16 || (y - y0) % 2 === 0) text(s, String(y), {x: X(y), y: 74, "text-anchor": "middle", "font-size": 12, fill: grey(), direction: "ltr"});
  }
  text(s, "סך הכול בשנה", {x: W - 6, y: 48, "text-anchor": "start", fill: grey()});
  rows.forEach((t, i) => {
    const y = top + i * rowH + rowH / 2, l = shortLabel(t.label);
    text(s, l.length > 32 ? l.slice(0, 31) + "…" : l, {x: W - 6, y: y + 4, "text-anchor": "start", "font-weight": 600});
    el("line", {x1: 8, x2: x0, y1: y, y2: y, stroke: grey(), "stroke-opacity": .16}, s);
    for (let yy = y0; yy <= y9; yy++) {
      const n = c[t.id + "|" + yy]; if (!n) continue;
      const g = el("g", {}, s);
      el("circle", {cx: X(yy), cy: y, r: 2.5 + (Math.min(cw, rowH) / 2 + 1) * Math.sqrt(n / mx), fill: color(t.id), "fill-opacity": .85}, g);
      act(g, `${l}, ${yy}: ${n} מסמכים`, () => ctx.filter({topic: String(t.id), y: yy}));
      g.addEventListener("pointerenter", ev => tipAt(tip, `<b>${esc(l)}</b><br>${yy}: ${n} מסמכים`, ev.clientX, ev.clientY, holder.parentElement));
      g.addEventListener("pointerleave", () => tip.hidden = true);
    }
  });
  holder.replaceChildren(s);
  const peak = Object.entries(tot).sort((a, b) => b[1] - a[1])[0];
  return {insight: peak ? `<p>השנה עם מספר המסמכים הגדול ביותר: <b>${peak[0]}</b> (${nf(peak[1])}).</p><p class="small">הגרף מראה מה פורסם ומתי ניתן, ולא כמה תביעות הוגשו. בשנים שבהן פורסמו פחות מסמכים, ייתכן שהיקף הפרסום השתנה ולא היקף הסכסוכים.</p>` : "<p>אין נתונים להצגה.</p>",
    legend: `<h4 aria-level="2">קריאת הציר</h4><p class="small">הזמן זורם מימין לשמאל. גודל העיגול הוא מספר המסמכים בנושא באותה שנה, והעמודות למעלה הן הסך הכול. לחיצה על עיגול מציגה את המסמכים.</p>`};
}

/* ---------------- 6. Sankey: office → topic → outcome ---------------- */
function drawFlow(ctx, holder, tip) {
  const {D, TOPICS, hits} = ctx, sub = (hits ? D.filter(d => hits.has(d.id)) : D).filter(d => OUTCOMES.includes(d.outcome) && d.office && d.topic !== undefined);
  if (sub.length < 5) { holder.innerHTML = `<p class="empty">אין מספיק מסמכים עם תוצאה מזוהה בתוצאות הנוכחיות.</p>`; return {insight: "<p>אין נתונים להצגה.</p>", legend: ""}; }
  const tl = id => shortLabel(TOPICS[id]?.label), order = (m, k) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, k).map(x => x[0]);
  const topT = order(count(sub, d => tl(d.topic)), 8), T = d => topT.includes(tl(d.topic)) ? tl(d.topic) : "נושאים אחרים";
  const cols = [order(count(sub, d => d.office), 20), [...topT, ...(sub.some(d => T(d) === "נושאים אחרים") ? ["נושאים אחרים"] : [])], OUTCOMES.filter(o => sub.some(d => d.outcome === o))];
  const key = [d => d.office, T, d => d.outcome], W = 1000, H = 620, nw = 14, gap = 12, colX = [W - 130, W / 2 + 60, 175];
  const pal = ["#0e6b63", "#c5773f", "#2b6cb0", "#8a7aa8", "#5c8a1e", "#b5452f", "#1a86a0", "#a5711a", "#7d4f83", "#4c6b8a", "#8e5b3e"];
  const s = svg(W, H, "תרשים זרימה: מהלשכה, דרך הנושא, לתוצאה");
  const nodes = cols.map((list, ci) => {
    const sc = (H - 20 - gap * (list.length - 1)) / sub.length; let y = 10;
    return list.map((name, i) => { const n = sub.filter(d => key[ci](d) === name).length, o = {name, n, y, h: n * sc, sc, out: y, inn: y, col: ci === 2 ? OUT_COLOR[name] : ci === 0 ? pal[i % pal.length] : dark() ? "#c9cddb" : "#3b3f4a"}; y += o.h + gap; return o; });
  });
  for (const ci of [0, 1]) {
    const pairs = count(sub, d => key[ci](d) + "|" + key[ci + 1](d));
    for (const A of nodes[ci]) for (const B of nodes[ci + 1]) {
      const n = pairs[A.name + "|" + B.name]; if (!n) continue;
      const ha = n * A.sc, hb = n * B.sc, xa = colX[ci] - nw, xb = colX[ci + 1], m = (xa + xb) / 2;
      const p = el("path", {d: `M${xa},${A.out} C${m},${A.out} ${m},${B.inn} ${xb},${B.inn} L${xb},${B.inn + hb} C${m},${B.inn + hb} ${m},${A.out + ha} ${xa},${A.out + ha} Z`, fill: ci ? B.col : A.col, "fill-opacity": .28}, s);
      A.out += ha; B.inn += hb;
      p.addEventListener("pointerenter", ev => { p.setAttribute("fill-opacity", .6); tipAt(tip, `${esc(A.name)} ← ${esc(B.name)}: <b>${n}</b>`, ev.clientX, ev.clientY, holder.parentElement); });
      p.addEventListener("pointerleave", () => { p.setAttribute("fill-opacity", .28); tip.hidden = true; });
    }
  }
  nodes.forEach((list, ci) => list.forEach(n => {
    el("rect", {x: colX[ci] - nw, y: n.y, width: nw, height: Math.max(1.5, n.h), rx: 3, fill: n.col}, s);
    const lab = n.name.length > 30 ? n.name.slice(0, 29) + "…" : n.name;
    if (ci === 2) text(s, `${lab} · ${n.n}`, {x: colX[2] - nw - 8, y: n.y + n.h / 2 + 4, "text-anchor": "end", "font-weight": 600, direction: "rtl"}).setAttribute("text-anchor", "start");
    else text(s, `${lab} · ${n.n}`, {x: ci ? colX[1] + 6 : W - 2, y: n.y + n.h / 2 + 4, "text-anchor": ci ? "end" : "start", "font-weight": 600, "paint-order": "stroke", stroke: dark() ? "#181d31" : "#fff", "stroke-width": 3});
  }));
  holder.replaceChildren(s);
  const first = nodes[0][0], ft = order(count(sub.filter(d => d.office === first.name), d => tl(d.topic)), 1)[0];
  return {insight: `<p>לשכת <b>${esc(first.name)}</b> מובילה במספר המסמכים עם תוצאה מזוהה (${nf(first.n)}). הנושא השכיח בה: <b>${esc(ft)}</b>.</p><p class="small">ההבדלים בין הלשכות משקפים גם מה נבחר לפרסום, ולא רק אילו סכסוכים הגיעו אליהן.</p>`,
    legend: `<h4 aria-level="2">קריאת הזרימה</h4><p class="small">מימין הלשכה, באמצע הנושא, משמאל התוצאה. עובי הפס הוא מספר המסמכים (${nf(sub.length)} בסך הכול).</p>`};
}

export function draw(id, ctx, holder, tip) {
  tip.hidden = true;
  mapState = null;
  return ({map: drawMap, issues: drawIssues, laws: drawLaws, heat: drawHeat, time: drawTime, flow: drawFlow})[id](ctx, holder, tip);
}
