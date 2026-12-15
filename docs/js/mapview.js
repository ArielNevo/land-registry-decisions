/* The rulings on a map: each ruling at the parcel it dealt with. The idea, the block index and part of the places come from
   topo-il, "מפה לעם" (https://omap.org.il, https://github.com/zomer-g/topo-il, MIT). Places and parcel outlines are files of
   this site (scripts/05e_map.py). Only the background map comes from another server, OpenFreeMap, and only after this tab opens. */
import {OUT_COLOR, OUTCOMES} from "./charts.js?v=8";
import {parseParcel} from "./parcel.js?v=8";

const $ = (s, el = document) => el.querySelector(s);
const ISRAEL = [[34.2, 29.45], [35.9, 33.35]], EMPTY = {type: "FeatureCollection", features: []};
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const HOW = {p: "המיקום לפי הגוש והחלקה שב־gov.il", t: "המיקום לפי הגוש והחלקה שבפתח פסק הדין", a: "המיקום לפי הכתובת", g: "מרכז הגוש. החלקה עצמה לא אותרה"};
const colorOf = o => OUT_COLOR[o] || OUT_COLOR["לא זוהה"];

export function createMap(c) {          // c: {REL, D, byId, esc, nf, fmtDate, outcomeClass, hits, places, scope, sync, reduce, toast}
  const {esc, nf} = c;
  let map = null, P = null, sites = new Map(), shown = [], sel = null, wait = null, blocks = null, start = null, firstFit = false;

  /* ---------- data ---------- */
  function group(ids) {                  // one point for each parcel, whatever the number of rulings there
    const m = new Map();
    for (const id of ids) {
      const p = P.pts[id]; if (!p || p[0] === null) continue;
      const k = p[2] === "p" || p[2] === "t" ? `${p[3]}/${p[4]}` : `@${p[0]},${p[1]}`;
      if (!m.has(k)) m.set(k, {k, at: [p[0], p[1]], how: p[2], g: p[3], h: p[4], ids: []});
      m.get(k).ids.push(id);
    }
    for (const s of m.values()) s.ids.sort((a, b) => (c.byId.get(b).date || "").localeCompare(c.byId.get(a).date || ""));
    return m;
  }
  const features = () => ({type: "FeatureCollection", features: [...sites.values()].map(s => ({type: "Feature", geometry: {type: "Point", coordinates: s.at},
    properties: {k: s.k, n: s.ids.length, c: colorOf(c.byId.get(s.ids[0]).outcome)}}))});
  const outline = k => P.shapes[k] ? {type: "Feature", geometry: P.shapes[k], properties: {k}} : null;

  /* ---------- the map itself, loaded once ---------- */
  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.append(s); });
  async function style() {
    try {
      const s = await fetch(STYLE, {signal: AbortSignal.timeout(9000)}).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
      s.layers = s.layers.filter(l => !/shield|natural_earth|ne2|boundary|label_country|label_state/.test(l.id));     // streets and towns only: borders and names of states are not this map's subject
      for (const l of s.layers) if (l.type === "symbol" && l.layout?.["text-field"]) l.layout["text-field"] = ["coalesce", ["get", "name:he"], ["get", "name"], ["get", "name_en"]];
      return s;
    } catch (e) {                        // without the background the points, the outlines and the list still work
      console.warn("background map", e);
      $("#mp-note").textContent = "מפת הרקע לא נטענה. הנקודות והרשימה פועלות בלעדיה.";
      return {version: 8, sources: {}, layers: [{id: "background", type: "background", paint: {"background-color": "#e9ebe6"}}]};
    }
  }
  async function build() {
    const V = new URL("../vendor/maplibre/", import.meta.url).href;
    if (!$("#mp-css")) { const l = document.createElement("link"); l.id = "mp-css"; l.rel = "stylesheet"; l.href = V + "maplibre-gl.css"; document.head.append(l); }
    const [st] = await Promise.all([style(), window.maplibregl ? 0 : script(V + "maplibre-gl.js")]), ml = window.maplibregl;
    if (ml.getRTLTextPluginStatus() === "unavailable") ml.setRTLTextPlugin(V + "mapbox-gl-rtl-text.js", true);
    map = new ml.Map({container: "mp", style: st, ...(start ? {center: start.slice(1), zoom: start[0]} : {bounds: ISRAEL, fitBoundsOptions: {padding: 10}}),
      minZoom: 6, maxZoom: 18.5, maxBounds: [[32.6, 28.6], [37.6, 34.2]], dragRotate: false, pitchWithRotate: false, attributionControl: false, fadeDuration: c.reduce ? 0 : 200,
      locale: {"NavigationControl.ZoomIn": "התקרבות", "NavigationControl.ZoomOut": "התרחקות", "AttributionControl.ToggleAttribution": "מקורות המפה", "Map.Title": "מפת פסקי הדין"}});
    map.touchZoomRotate.disableRotation();
    map.addControl(new ml.NavigationControl({showCompass: false}), "top-left");
    map.addControl(new ml.AttributionControl({compact: innerWidth < 700, customAttribution: 'חלקות: המרכז למיפוי ישראל, דרך <a href="https://www.over.org.il" target="_blank" rel="noopener">גרסאות לעם</a>'}), "bottom-left");
    await new Promise(ok => map.once("load", ok));
    const text = !!st.glyphs;
    map.addSource("outlines", {type: "geojson", data: {type: "FeatureCollection", features: Object.keys(P.shapes).map(outline)}});
    map.addSource("picked", {type: "geojson", data: EMPTY});
    map.addSource("docs", {type: "geojson", data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 13, clusterProperties: {sum: ["+", ["get", "n"]]}});
    map.addLayer({id: "outlines", type: "line", source: "outlines", minzoom: 14, paint: {"line-color": "#0e6b63", "line-width": 1.2, "line-opacity": .55}});
    map.addLayer({id: "picked-f", type: "fill", source: "picked", paint: {"fill-color": "#f2a65a", "fill-opacity": .28}});
    map.addLayer({id: "picked-l", type: "line", source: "picked", paint: {"line-color": "#b5521b", "line-width": 2.6}});
    map.addLayer({id: "groups", type: "circle", source: "docs", filter: ["has", "point_count"], paint: {"circle-color": "#0b1230", "circle-opacity": .86, "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["step", ["get", "sum"], 15, 10, 19, 50, 25, 150, 32]}});
    map.addLayer({id: "dots", type: "circle", source: "docs", filter: ["!", ["has", "point_count"]], paint: {"circle-color": ["get", "c"], "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, ["case", [">", ["get", "n"], 1], 7, 5.5], 15, ["case", [">", ["get", "n"], 1], 12, 9]]}});
    if (text) {
      const font = {"text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true, "text-ignore-placement": true}, paint = {"text-color": "#fff"};
      map.addLayer({id: "groups-n", type: "symbol", source: "docs", filter: ["has", "point_count"], layout: {...font, "text-field": ["to-string", ["get", "sum"]]}, paint});
      map.addLayer({id: "dots-n", type: "symbol", source: "docs", minzoom: 12, filter: ["all", ["!", ["has", "point_count"]], [">", ["get", "n"], 1]], layout: {...font, "text-size": 11, "text-field": ["to-string", ["get", "n"]]}, paint});
    }
    map.on("click", async e => {
      const r = 10, box = [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], f = map.queryRenderedFeatures(box, {layers: ["dots", "groups"]});      // a fingertip is wider than a dot
      const near = f.sort((a, b) => dist(a, e.point) - dist(b, e.point))[0];
      if (!near) { pick(null); return; }
      if (near.properties.cluster_id === undefined) pick(near.properties.k, false);
      else { const z = await map.getSource("docs").getClusterExpansionZoom(near.properties.cluster_id); map.easeTo({center: near.geometry.coordinates, zoom: Math.min(z + .3, 17), animate: !c.reduce}); }
    });
    for (const l of ["dots", "groups"]) { map.on("mouseenter", l, () => { map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", l, () => { map.getCanvas().style.cursor = ""; }); }
    map.on("moveend", () => { list(); c.sync(); });
    window.addEventListener("resize", () => map.resize());
  }
  const dist = (f, p) => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - p.x, q.y - p.y); };

  /* ---------- what is shown ---------- */
  const ready = () => wait ??= (async () => { P = await c.places(); sites = group(c.hits().ids); await build(); })().catch(e => { wait = null; throw e; });
  function update() {
    if (!P) return;
    const h = c.hits(); sites = group(h.ids);
    const placed = [...sites.values()].reduce((s, x) => s + x.ids.length, 0);
    $("#mp-scope").innerHTML = h.label && !h.ids.length
      ? `בתוצאות החיפוש הנוכחי אין פסקי דין, ולכן אין מה להציג. החלטות בעררים, נהלים וחוקים אינם על המפה. <button type="button" class="link" data-mpall="1">כל פסקי הדין על המפה</button>`
      : h.label
      ? `<b>${placed === 1 ? "פסק דין אחד" : nf(placed) + " פסקי דין"}</b> מתוך ${esc(h.label)}${h.ids.length > placed ? `. ל־${nf(h.ids.length - placed)} נוספים אין מיקום ידוע` : ""}. <button type="button" class="link" data-mpall="1">כל פסקי הדין על המפה</button>`
      : `<b>${nf(placed)}</b> פסקי דין על המפה, מתוך ${nf(h.ids.length)}. לאחרים אין במסמך גוש, חלקה או כתובת.`;
    if (!map?.getSource("docs")) return;
    map.getSource("docs").setData(features());
    if (sel && !sites.has(sel)) pick(null);
    list();
    if (h.label && !start && !firstFit) fitAll();
    if (sites.size) firstFit = true;
  }
  function fitAll() {
    const pts = [...sites.values()].map(s => s.at); if (!pts.length) return;
    const b = pts.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [99, 99, 0, 0]);
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: 50, maxZoom: 15, animate: !c.reduce});
  }
  const row = (id, where = true) => {
    const d = c.byId.get(id), p = P.pts[id];
    return `<li><button type="button" class="mp-row" data-open="${esc(id)}"><span class="mp-top"><i style="background:${colorOf(d.outcome)}"></i><b>${esc(where ? [p[5], d.city].filter(Boolean).join(", ") || `גוש ${p[3]}` : d.kind)}</b><span class="num">${c.fmtDate(d.date)}</span></span>
      <span class="mp-sum">${esc(d.summary || d.issues.slice(0, 3).join(" · "))}</span><span class="mp-out">${esc(d.outcome && d.outcome !== "לא זוהה" ? d.outcome : "התוצאה לא זוהתה")} · תיק <bdi class="num">${esc(d.case)}</bdi></span></button></li>`;
  };
  function list() {                      // the same rulings as text: for a keyboard, a screen reader and for reading one after the other
    if (!map) return;
    const b = map.getBounds(); shown = [...sites.values()].filter(s => b.contains(s.at)).flatMap(s => s.ids).sort((x, y) => (c.byId.get(y).date || "").localeCompare(c.byId.get(x).date || ""));
    $("#mp-count").textContent = shown.length ? `${shown.length === 1 ? "פסק דין אחד" : nf(shown.length) + " פסקי דין"} בשטח שרואים` : "אין פסקי דין בשטח שרואים";
    $("#mp-list").innerHTML = shown.slice(0, 30).map(x => row(x)).join("") + (shown.length > 30 ? `<li class="muted small">מוצגים 30 האחרונים. התקרבו במפה כדי לראות את האחרים.</li>` : "");
  }
  function pick(k, move = true) {
    const s = k && sites.get(k), box = $("#mp-card"); sel = s ? k : null;
    const o = s && outline(k);
    map.getSource("picked").setData(o ? {type: "FeatureCollection", features: [o]} : EMPTY);
    if (!s) { box.hidden = true; return; }
    const p = P.pts[s.ids[0]], d = c.byId.get(s.ids[0]), exact = s.how === "p" || s.how === "t";
    box.innerHTML = `<button class="x" type="button" data-mpclose aria-label="סגירת הכרטיס">✕</button>
      <h2>${esc([p[5], d.city].filter(Boolean).join(", ") || "מיקום פסק הדין")}</h2>
      <p class="muted small">${s.g ? `גוש <bdi class="num">${s.g}</bdi>${s.h && exact ? ` חלקה <bdi class="num">${s.h}</bdi>` : ""}. ` : ""}${HOW[s.how]}.</p>
      <ol class="mp-docs">${s.ids.map(x => row(x, false)).join("")}</ol>
      ${exact ? `<a class="btn small-btn" href="${omap(s)}" target="_blank" rel="noopener">עוד על החלקה ב"מפה לעם"</a>` : ""}`;
    box.hidden = false; box.scrollTop = 0;
    if (move) map.easeTo({center: s.at, zoom: Math.max(map.getZoom(), exact ? 16 : 14.5), offset: [0, innerWidth < 760 ? -90 : 0], animate: !c.reduce});
  }
  const omap = s => `https://omap.org.il/?p=law&b=streets&buildings=p:${s.g}-${s.h}#map=17/${s.at[1]}/${s.at[0]}/0/0`;

  /* ---------- going to a place ---------- */
  const say = t => { $("#mp-note").textContent = t; };
  async function go(q) {
    q = q.trim(); if (!q) return;
    const x = parseParcel(q); say("");
    if (x) {
      if (!x.bare && c.hits().label && !(x.h && sites.has(`${x.g}/${x.h}`))) c.scope();             // the parcel may be outside the current search
      if (x.h && sites.has(`${x.g}/${x.h}`)) { pick(`${x.g}/${x.h}`); return; }
      const same = [...sites.values()].filter(s => s.g === x.g);
      blocks ??= await fetch(`data/gush-index.json?${c.REL}`).then(r => r.json()).catch(() => null);
      const b = blocks?.g.find(r => r[0] === x.g);
      pick(null);
      if (!b) { say(`גוש ${x.g} לא נמצא במפת הגושים.`); return; }
      map.fitBounds([[b[1] / 1e4, b[2] / 1e4], [b[3] / 1e4, b[4] / 1e4]], {padding: 30, maxZoom: 16.5, animate: !c.reduce});
      const n = same.reduce((a, s) => a + s.ids.length, 0);
      say(`${x.h ? `אין במאגר פסק דין על חלקה ${x.h} בגוש ${x.g}. ` : ""}${n ? `בגוש ${x.g} ${n === 1 ? "יש פסק דין אחד" : `יש ${nf(n)} פסקי דין`}.` : `אין במאגר פסקי דין בגוש ${x.g}.`}${blocks.loc[b[5]] ? ` הגוש נמצא באזור ${blocks.loc[b[5]]}.` : ""}`);
      return;
    }
    const norm = s => String(s || "").replace(/[-־–"'׳״]/g, " ").replace(/\s+/g, " ").trim(), n = norm(q), words = n.split(" ");
    const find = () => {
      const all = [...sites.values()], city = all.filter(s => s.ids.some(id => norm(c.byId.get(id).city) === n));
      return city.length ? city : all.filter(s => s.ids.some(id => { const t = " " + norm((P.pts[id][5] || "") + " " + c.byId.get(id).city) + " "; return words.every(w => t.includes(" " + w)); }));
    };
    let hit = find(); if (!hit.length && c.hits().label) { c.scope(); hit = find(); }
    pick(null);
    if (!hit.length) { say(`לא נמצאו פסקי דין לפי "${q}". אפשר לכתוב יישוב, רחוב, או גוש וחלקה.`); return; }
    if (hit.length === 1) { pick(hit[0].k); return; }
    const xs = hit.map(s => s.at[0]).sort((a, b) => a - b), ys = hit.map(s => s.at[1]).sort((a, b) => a - b), cutN = Math.floor(hit.length * .04);     // a stray point does not decide the view
    map.fitBounds([[xs[cutN], ys[cutN]], [xs[xs.length - 1 - cutN], ys[ys.length - 1 - cutN]]], {padding: 50, maxZoom: 16, animate: !c.reduce});
    const k = hit.reduce((a, s) => a + s.ids.length, 0); say(`${nf(k)} פסקי דין לפי "${q}".`);
  }
  function near() {
    if (!navigator.geolocation) { say("הדפדפן לא מאפשר לאתר מיקום."); return; }
    say("מאתר את המיקום…");
    navigator.geolocation.getCurrentPosition(({coords: {longitude: x, latitude: y}}) => {
      if (x < 33.9 || x > 36 || y < 29.3 || y > 33.5) { say("המיקום מחוץ לשטח המפה."); return; }
      say(""); pick(null); map.easeTo({center: [x, y], zoom: 14, animate: !c.reduce});
    }, () => say("לא התקבל אישור לאתר את המיקום. אפשר לכתוב יישוב או גוש."), {maximumAge: 6e5, timeout: 12000});
  }

  /* ---------- events ---------- */
  $("#mform").addEventListener("submit", e => { e.preventDefault(); ready().then(() => go($("#mq").value)); });
  $("#mp-near").onclick = () => ready().then(near);
  $("#mp-home").onclick = () => ready().then(() => { pick(null); say(""); map.fitBounds(ISRAEL, {padding: 10, animate: !c.reduce}); });
  $("#view-map").addEventListener("click", e => { if (e.target.closest("[data-mpclose]")) { pick(null); $("#mp-list .mp-row")?.focus({preventScroll: true}); } else if (e.target.closest("[data-mpall]")) c.scope(); });
  $("#mp-legend").innerHTML = [...OUTCOMES, "החלטת ביניים", "לא זוהה"].map(o => `<span><i style="background:${colorOf(o)}"></i>${esc(o)}</span>`).join("");

  return {
    update, parcel: () => P,
    async show({m, at} = {}) {
      const v = /^([\d.]+)\/([\d.]+)\/([\d.]+)$/.exec(m || ""); if (v && !map) start = [+v[1], +v[3], +v[2]];
      try { await ready(); } catch (e) { console.error(e); $("#mp").innerHTML = `<p class="mp-fail">המפה לא נטענה. בדקו את החיבור לרשת ונסו שוב.</p>`; return; }
      map.resize(); update();
      if (v && map) map.jumpTo({center: [+v[3], +v[2]], zoom: +v[1]});
      if (at) { const s = [...sites.values()].find(x => x.ids.includes(at)); if (s) pick(s.k); }
    },
    state: () => { if (!map || !firstFit) return ""; const p = map.getCenter(); return `${map.getZoom().toFixed(1)}/${p.lat.toFixed(4)}/${p.lng.toFixed(4)}`; },
  };
}
