/* Shared engine of the two films: scenes on a timeline, drawn as a pure function of time.
   A film calls def(id, seconds, build) per scene and film({...texts}) at the end; render.mjs drives renderFrame(t). */
'use strict';
const S = window.STATS || {}, NARR = (S.search && S.search.narration) || {}, NARR_LEAD = 0.7, NARR_TAIL = 0.8;
const MEDIA = '../docs/media/', W = 1280, H = 720, TR = 0.9;
const fmt = n => Number(n).toLocaleString('en-US');
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const P = (t, a, b) => clamp((t - a) / (b - a));
const lerp = (a, b, x) => a + (b - a) * x;
const eOut = x => 1 - Math.pow(1 - x, 3);
const eInOut = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const eBack = x => x <= 0 ? 0 : 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const C = { navy: '#0b1230', navy2: '#141a3d', paper: '#f6f3ec', amber: '#f2a65a', copper: '#c5773f', mint: '#a9e7cb', green: '#7fc9b6', blue: '#7f8cff', muted: '#b4bad4', coral: '#ff8a6b' };

const stage = document.getElementById('stage');
const el = (html, parent) => { const d = document.createElement('div'); d.innerHTML = html.trim(); const n = d.firstElementChild; if (parent) parent.appendChild(n); return n; };
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
const rise = (n, p, dy = 26) => { n.style.opacity = p; n.style.transform = `translateY(${(1 - p) * dy}px)`; };

/* the cadastral field behind every scene: parcels of a block map, some of them lighting up */
function parcels(scene, seed, { size = 118, opacity = 1, lights = 10 } = {}) {
  const r = rng(seed), g = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'field' }, scene), nx = Math.ceil(W / size) + 3, ny = Math.ceil(H / size) + 3, pt = [], cells = [];
  g.style.opacity = opacity;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pt.push([(i - 1) * size + (r() - .5) * size * .5 + j * 10, (j - 1) * size + (r() - .5) * size * .42 - i * 5]);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = pt[j * (nx + 1) + i], b = pt[j * (nx + 1) + i + 1], c = pt[(j + 1) * (nx + 1) + i + 1], d = pt[(j + 1) * (nx + 1) + i], k = r();
    if (k < .4) { const m = mix(a, b, .35 + r() * .3), n = mix(d, c, .35 + r() * .3); cells.push([a, m, n, d], [m, b, c, n]); }
    else if (k < .7) { const t = .35 + r() * .3, m = mix(a, d, t), n = mix(b, c, t); cells.push([a, b, n, m], [m, n, c, d]); } else cells.push([a, b, c, d]);
  }
  for (const c of cells) sv('polygon', { points: c.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '), fill: 'none', stroke: 'rgba(190,225,220,.13)', 'stroke-width': 1 }, g);
  const col = [C.amber, C.mint, C.copper, C.blue], lit = Array.from({ length: lights }, (_, i) => {
    const c = cells[Math.floor(r() * cells.length)];
    return { n: sv('polygon', { points: c.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '), fill: col[i % 4], stroke: col[i % 4], 'stroke-width': 1.5 }, g), ph: r() * 6, sp: .35 + r() * .35 };
  });
  return t => lit.forEach(l => l.n.setAttribute('opacity', (Math.max(0, Math.sin(t * l.sp + l.ph)) * .26).toFixed(3)));
}
function heading(scene, text, sub) {
  const n = el(`<div class="head"><h2>${text}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`, scene), a = n.querySelector('h2'), b = n.querySelector('p');
  return t => { rise(a, eOut(P(t, .35, 1.05))); if (b) rise(b, eOut(P(t, .65, 1.35)), 18); };
}

const SCENES = [];
function def(id, dur, build) { const n = NARR[id]?.dur; SCENES.push({ id, dur: n ? Math.max(Math.min(dur, 6), NARR_LEAD + n + NARR_TAIL) : dur, build, voiced: !!n }); }

function film(texts) {
  let acc = 0;
  for (const s of SCENES) {
    s.start = acc; s.end = acc += s.dur;
    s.el = el(`<div class="scene" id="${s.id}"></div>`, stage);
    s.update = s.build(s.el, s.dur);
  }
  /* a scene enters like a parcel of land being divided: the dividing line sweeps and the new plot takes its place */
  window.renderFrame = t => SCENES.forEach((s, i) => {
    const vis = t >= s.start && (i === SCENES.length - 1 || t < s.end + TR);
    s.el.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) return;
    const p = i ? eInOut(P(t, s.start, s.start + TR)) : 1, x = lerp(W + 260, -260, p), k = i % 2 ? 170 : -170;
    s.el.style.zIndex = i + 1;
    s.el.style.clipPath = p >= 1 ? 'none' : `polygon(${x + k}px 0, ${W}px 0, ${W}px ${H}px, ${x - k}px ${H}px)`;
    s.update(t - s.start, t);
  });
  window.DURATION = acc;
  window.SCENE_TIMES = SCENES.map(s => ({ id: s.id, start: s.start, end: s.end, narr: s.voiced ? s.start + NARR_LEAD : null }));
  window.describe = () => SCENES.map(s => ({ start: s.start, end: s.end, text: texts[s.id] }));
  window.sceneReady = (async () => {
    const f = [['900 40px "Frank Ruhl Libre"', 'טאבו'], ['400 20px Heebo', 'מרשם'], ['700 20px Heebo', 'מרשם'], ['600 20px "IBM Plex Mono"', '0123']];
    await Promise.all(f.map(([a, b]) => document.fonts.load(a, b)));
    await Promise.all([...document.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    window.renderFrame(0);
    return { missing: f.filter(([a, b]) => !document.fonts.check(a, b)).map(x => x[0]), duration: acc };
  })();
}
