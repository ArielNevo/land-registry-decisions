/* The rulings on a map: each ruling at the parcel it dealt with. Places, parcel outlines and the block index are files of this site
   (scripts/05e_map.py, from the Survey of Israel). Only the background map comes from another server, OpenFreeMap, and only after
   this tab opens. */
import {count} from "./count.js?v=12";
import {OUT_COLOR, OUTCOMES} from "./charts.js?v=12";
import {parseParcel} from "./parcel.js?v=12";

const $ = (s, el = document) => el.querySelector(s);
const ISRAEL = [[34.2, 29.45], [35.9, 33.35]], EMPTY = {type: "FeatureCollection", features: []};
const STYLE = n => `https://tiles.openfreemap.org/styles/${n}`;
const BASES = {positron: "בהיר", liberty: "מפורט", dark: "כהה"};
// the light background in the site's own colours: warm paper, soft teal water, copper main roads
const PAPER = {background: {"background-color": "#f4efe4"}, park: {"fill-color": "#e5e9d8"}, landcover_wood: {"fill-color": "#dfe5d2"}, water: {"fill-color": "#bdd7d3"},
  waterway: {"line-color": "#a9cbc6"}, landuse_residential: {"fill-color": "#efe8da"}, building: {"fill-color": "#e8dfcd", "fill-outline-color": "#d8cab0"},
  road_area_pier: {"fill-color": "#f4efe4"}, road_pier: {"line-color": "#f4efe4"}, highway_minor: {"line-color": "#fffaf1"}, highway_path: {"line-color": "#f8f1e4"},
  highway_major_casing: {"line-color": "#e0d2b9"}, highway_major_inner: {"line-color": "#fffaf1"}, highway_motorway_casing: {"line-color": "#e3c29d"},
  highway_motorway_inner: {"line-color": "#f8dfc2"}, highway_motorway_bridge_casing: {"line-color": "#e3c29d"}, highway_motorway_bridge_inner: {"line-color": "#f8dfc2"},
  water_name_point_label: {"text-color": "#2f6f68"}, water_name_line_label: {"text-color": "#2f6f68"}};
const YEARS = [[0, 2014, "עד 2014", "#d9b26f"], [2015, 2019, "2015–2019", "#8bb174"], [2020, 2022, "2020–2022", "#2f8a7d"], [2023, 9999, "מ־2023", "#2b4f9e"]];
const HOT = "#d1495b", COLD = "#9097ab", OTHER = "שאר פסקי הדין";
const town = t => String(t || "").replace(/\s*-\s*/g, "-");
const WON = new Set(["התקבלה", "התקבלה בחלקה"]);
const HOW = {p: "המיקום לפי הגוש והחלקה שב־gov.il", t: "המיקום לפי הגוש והחלקה שבפתח פסק הדין", a: "המיקום לפי הכתובת", g: "מרכז הגוש. החלקה עצמה לא אותרה"};
const colorOf = o => OUT_COLOR[o] || OUT_COLOR["לא זוהה"];
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;

export function createMap(c) {          // c: {REL, D, byId, esc, nf, fmtDate, outcomeClass, hits, places, scope, sync, reduce, toast}
  const {esc, nf} = c;
  let map = null, P = null, sites = new Map(), shown = [], sel = null, wait = null, blocks = null, start = null, firstFit = false;
  // how the points look: colour by outcome, by year, or one topic against the rest; the categories the visitor switched off; heat; background
  const V = {mode: "out", issue: "", hide: new Set(), heat: true, lines: true, d3: false, base: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "positron"};
  let NAT = null;                        // the whole country, for comparison: computed once from every placed ruling
  const issuesOf = id => c.byId.get(id).issues || [];
  function cat(id) {                     // the legend category of one ruling
    const d = c.byId.get(id);
    if (V.mode === "year") return (YEARS.find(([a, b]) => d.year >= a && d.year <= b) || YEARS[0])[2];
    if (V.mode === "issue") return issuesOf(id).includes(V.issue) ? V.issue : OTHER;
    return OUT_COLOR[d.outcome] ? d.outcome : "לא זוהה";
  }
  const catColor = k => V.mode === "year" ? (YEARS.find(y => y[2] === k) || YEARS[0])[3] : V.mode === "issue" ? (k === OTHER ? COLD : HOT) : colorOf(k);
  const cats = () => V.mode === "year" ? YEARS.map(y => y[2]) : V.mode === "issue" ? [V.issue, OTHER] : [...OUTCOMES, "החלטת ביניים", "לא זוהה"];

  /* ---------- data ---------- */
  function group(ids) {                  // one point for each parcel, whatever the number of rulings there
    const m = new Map();
    for (const id of ids) {
      const p = P.pts[id]; if (!p || p[0] === null || V.hide.has(cat(id))) continue;
      const k = p[2] === "p" || p[2] === "t" ? `${p[3]}/${p[4]}` : `@${p[0]},${p[1]}`;
      if (!m.has(k)) m.set(k, {k, at: [p[0], p[1]], how: p[2], g: p[3], h: p[4], ids: []});
      m.get(k).ids.push(id);
    }
    for (const s of m.values()) s.ids.sort((a, b) => (c.byId.get(b).date || "").localeCompare(c.byId.get(a).date || ""));
    return m;
  }
  function look(s) {
    const hot = V.mode === "issue" ? s.ids.some(id => issuesOf(id).includes(V.issue)) : true;
    return {hot, c: V.mode === "issue" ? (hot ? HOT : COLD) : catColor(cat(s.ids[0])), o: hot ? 1 : .45};
  }
  function features() {
    return {type: "FeatureCollection", features: [...sites.values()].map(s => {
      const hot = V.mode === "issue" ? s.ids.some(id => issuesOf(id).includes(V.issue)) : true;
      return {type: "Feature", geometry: {type: "Point", coordinates: s.at},
        properties: {k: s.k, n: s.ids.length, h: V.mode === "issue" ? s.ids.filter(id => issuesOf(id).includes(V.issue)).length : s.ids.length, c: V.mode === "issue" ? (hot ? HOT : COLD) : catColor(cat(s.ids[0])), o: hot ? 1 : .45, w: hot ? s.ids.length : .12 * s.ids.length}};
    })};
  }
  const outline = k => P.shapes[k] ? {type: "Feature", geometry: P.shapes[k], properties: {k}} : null;

  /* ---------- the map itself, loaded once ---------- */
  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.append(s); });
  async function style(name = V.base) {
    try {
      const s = await fetch(STYLE(name), {signal: AbortSignal.timeout(9000)}).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
      s.layers = s.layers.filter(l => !/shield|natural_earth|ne2|boundary|label_country|label_state/.test(l.id));     // streets and towns only: borders and names of states are not this map's subject
      for (const l of s.layers) if (l.type === "symbol" && l.layout?.["text-field"]) l.layout["text-field"] = ["coalesce", ["get", "name:he"], ["get", "name"], ["get", "name_en"]];
      if (name === "positron") for (const l of s.layers) {
        if (PAPER[l.id]) l.paint = {...l.paint, ...PAPER[l.id]};
        if (l.type === "symbol" && /^label_/.test(l.id)) l.paint = {...l.paint, "text-color": "#3b2f22", "text-halo-color": "#f4efe4"};
        if (l.type === "symbol" && /^highway-name/.test(l.id)) l.paint = {...l.paint, "text-color": "#7a6a55", "text-halo-color": "#fffaf1"};
      }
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
      minZoom: 6, maxZoom: 18.5, maxBounds: [[32.6, 28.6], [37.6, 34.2]], dragRotate: false, pitchWithRotate: false, cooperativeGestures: matchMedia("(pointer: coarse)").matches,      // one finger scrolls the page, two move the map
      attributionControl: false, fadeDuration: c.reduce ? 0 : 200,
      locale: {"NavigationControl.ZoomIn": "התקרבות", "NavigationControl.ZoomOut": "התרחקות", "AttributionControl.ToggleAttribution": "מקורות המפה", "Map.Title": "מפת פסקי הדין", "CooperativeGesturesHandler.MobileHelpText": "להזזת המפה משתמשים בשתי אצבעות", "CooperativeGesturesHandler.WindowsHelpText": "להגדלה: Ctrl וגלגלת", "CooperativeGesturesHandler.MacHelpText": "להגדלה: ⌘ וגלגלת"}});
    map.touchZoomRotate.disableRotation();
    map.addControl(new ml.NavigationControl({showCompass: false}), "top-left");
    map.addControl(new ml.AttributionControl({compact: innerWidth < 700, customAttribution: 'גושים וחלקות: <a href="https://www.govmap.gov.il" target="_blank" rel="noopener">המרכז למיפוי ישראל</a>'}), "bottom-left");
    await new Promise(ok => map.once("load", ok));
    map.addControl(new ml.ScaleControl({unit: "metric"}), "bottom-right");
    document.querySelector("#mp .maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
    overlay(!!st.glyphs);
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
  function overlay(text) {               // our sources and layers, on top of whichever background
    const dk = V.base === "dark";
    map.addSource("outlines", {type: "geojson", data: EMPTY});
    map.addSource("picked", {type: "geojson", data: EMPTY});
    map.addSource("heat", {type: "geojson", data: EMPTY});
    map.addSource("docs", {type: "geojson", data: EMPTY, cluster: true, clusterRadius: 44, clusterMaxZoom: 13, clusterProperties: {sum: ["+", ["get", "n"]], hot: ["+", ["get", "h"]]}});
    map.addLayer({id: "outlines", type: "line", source: "outlines", minzoom: 14, layout: {visibility: V.lines ? "visible" : "none"}, paint: {"line-color": dk ? "#7fd1c5" : "#0e6b63", "line-width": 1.2, "line-opacity": .6}});
    map.addLayer({id: "parcels", type: "fill", source: "outlines", minzoom: 14.5, layout: {visibility: V.lines ? "visible" : "none"}, paint: {"fill-color": ["get", "c"], "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.5, ["*", .3, ["get", "o"]]]}}, "outlines");
    const bsrc = Object.keys(map.getStyle().sources).find(k => map.getStyle().sources[k].type === "vector");
    if (bsrc) map.addLayer({id: "b3d", type: "fill-extrusion", source: bsrc, "source-layer": "building", minzoom: 14, layout: {visibility: V.d3 ? "visible" : "none"},
      paint: {"fill-extrusion-color": dk ? "#2d3550" : "#e4d9c4", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 9], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": .82}});
    map.addLayer({id: "picked-f", type: "fill", source: "picked", paint: {"fill-color": "#f2a65a", "fill-opacity": .28}});
    map.addLayer({id: "picked-x", type: "fill-extrusion", source: "picked", layout: {visibility: V.d3 ? "visible" : "none"}, paint: {"fill-extrusion-color": "#e07b39", "fill-extrusion-height": 42, "fill-extrusion-opacity": .78}});
    map.addLayer({id: "picked-l", type: "line", source: "picked", paint: {"line-color": dk ? "#f2a65a" : "#b5521b", "line-width": 2.6}});
    map.addLayer({id: "heat", type: "heatmap", source: "heat", maxzoom: 15.5, layout: {visibility: V.heat ? "visible" : "none"}, paint: {
      "heatmap-weight": ["min", ["get", "w"], 3], "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 6, .22, 9, .45, 12, .9, 14, 1.6],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 6, 6, 9, 11, 12, 20, 14, 30], "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 12.5, .85, 15.5, 0],
      "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(255,230,160,0)", .15, "#ffe08a", .35, "#f2a65a", .6, "#e2603d", .85, "#b02a3e", 1, "#6b1340"]}});
    map.addLayer({id: "groups", type: "circle", source: "docs", filter: ["has", "point_count"], paint: {"circle-color": dk ? "#3d4f93" : "#0b1230", "circle-opacity": .88, "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["step", ["get", "sum"], 15, 10, 19, 50, 25, 150, 32]}});
    map.addLayer({id: "dots", type: "circle", source: "docs", filter: ["!", ["has", "point_count"]], paint: {"circle-color": ["get", "c"], "circle-opacity": ["get", "o"], "circle-stroke-opacity": ["get", "o"], "circle-stroke-color": dk ? "#0f1220" : "#fff", "circle-stroke-width": 2, "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, ["case", [">", ["get", "n"], 1], 7, 5.5], 15, ["case", [">", ["get", "n"], 1], 12, 9]]}});
    if (text) {
      const font = {"text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true, "text-ignore-placement": true}, paint = {"text-color": "#fff"};
      map.addLayer({id: "groups-n", type: "symbol", source: "docs", filter: ["has", "point_count"], layout: {...font, "text-field": ["to-string", ["get", "sum"]]}, paint});
      map.addLayer({id: "dots-n", type: "symbol", source: "docs", minzoom: 12, filter: ["all", ["!", ["has", "point_count"]], [">", ["get", "n"], 1]], layout: {...font, "text-size": 11, "text-field": ["to-string", ["get", "n"]]}, paint});
    }
    groupsLook();
    heatZoom();
  }
  function groupsLook() {                // with one topic, a group counts that topic only, and a group without it is grey
    if (!map?.getLayer("groups")) return;
    const dk = V.base === "dark", one = V.mode === "issue";
    map.setPaintProperty("groups", "circle-color", one ? ["case", [">", ["get", "hot"], 0], "#a3243b", COLD] : dk ? "#3d4f93" : "#0b1230");
    map.setPaintProperty("groups", "circle-opacity", one ? ["case", [">", ["get", "hot"], 0], .9, .45] : .88);
    map.setPaintProperty("groups", "circle-radius", one ? ["case", [">", ["get", "hot"], 0], ["step", ["get", "hot"], 15, 10, 19, 50, 25, 150, 32], 9] : ["step", ["get", "sum"], 15, 10, 19, 50, 25, 150, 32]);
    if (map.getLayer("groups-n")) map.setLayoutProperty("groups-n", "text-field", one ? ["case", [">", ["get", "hot"], 0], ["to-string", ["get", "hot"]], ""] : ["to-string", ["get", "sum"]]);
  }
  function heatZoom() {                  // with heat on, single points join it only from street level
    for (const l of ["groups", "dots", "groups-n", "dots-n"]) if (map.getLayer(l)) map.setLayerZoomRange(l, V.heat ? 12.5 : 0, 24);
    if (map.getLayer("heat")) map.setLayoutProperty("heat", "visibility", V.heat ? "visible" : "none");
  }
  function three() {                    // buildings stand up, and the parcel of the chosen ruling rises above them
    for (const l of ["b3d", "picked-x"]) if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", V.d3 ? "visible" : "none");
    if (map.getLayer("picked-f")) map.setLayoutProperty("picked-f", "visibility", V.d3 ? "none" : "visible");
    map.easeTo({pitch: V.d3 ? 55 : 0, zoom: V.d3 ? Math.max(map.getZoom(), 15.5) : map.getZoom(), animate: !c.reduce, duration: 900});
  }
  async function background(name) {
    V.base = name; const st = await style(name), at = sel;
    map.setStyle(st, {diff: false}); await new Promise(ok => map.once("style.load", ok));
    overlay(!!st.glyphs); draw(); if (at) pick(at, false); if (V.d3) three();
    $("#mp-box").dataset.base = name;
  }
  function draw() {
    if (!map?.getSource("docs")) return;
    map.getSource("docs").setData(features());
    map.getSource("heat").setData(features());
    map.getSource("outlines").setData({type: "FeatureCollection", features: [...sites.values()].filter(s => P.shapes[s.k]).map(s => ({type: "Feature", geometry: P.shapes[s.k], properties: {k: s.k, ...look(s)}}))});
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
    legend();
    if (!map?.getSource("docs")) return;
    draw();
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
    area();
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
      <div class="mp-links">${exact ? `<a class="btn small-btn" href="${govmap(s)}" target="_blank" rel="noopener">החלקה ב־GovMap, עם תצלום אוויר</a>` : ""}
        <a class="btn small-btn" href="https://www.gov.il/he/service/land_registration_extract" target="_blank" rel="noopener">הזמנת נסח רישום</a></div>
      ${s.g && same(s) ? `<p class="small"><button type="button" class="link" data-mpgush="${s.g}">${same(s) === 1 ? "עוד פסק דין אחד" : `עוד ${nf(same(s))} פסקי דין`} באותו גוש</button></p>` : ""}`;
    box.hidden = false; box.scrollTop = 0;
    if (move) map.easeTo({center: s.at, zoom: Math.max(map.getZoom(), exact ? 16 : 14.5), offset: [0, innerWidth < 760 ? -90 : 0], animate: !c.reduce});
  }
  const same = s => [...sites.values()].filter(x => x.g === s.g && x.k !== s.k).reduce((a, x) => a + x.ids.length, 0);
  const govmap = s => `https://www.govmap.gov.il/?q=${encodeURIComponent(`גוש ${s.g} חלקה ${s.h}`)}`;

  /* ---------- what the places say ---------- */
  const placed = () => Object.keys(P.pts).filter(id => P.pts[id][0] !== null && c.byId.has(id));
  function national() {
    if (NAT) return NAT;
    const ids = placed(), iss = new Map(), towns = new Map();
    for (const id of ids) {
      for (const i of issuesOf(id)) iss.set(i, (iss.get(i) || 0) + 1);
      const t = P.towns?.[P.tw?.[id]]; if (t) (towns.get(t) || towns.set(t, []).get(t)).push(id);
    }
    return NAT = {n: ids.length, iss, towns, won: share(ids)};
  }
  function share(ids) {                  // of the rulings whose outcome is known: how many were accepted, fully or in part
    const known = ids.filter(id => OUTCOMES.includes(c.byId.get(id).outcome));
    return {known: known.length, won: known.filter(id => WON.has(c.byId.get(id).outcome)).length};
  }
  function standout(ids, min = 5) {       // the topic that is most over-represented here against the whole country
    const N = national(), m = new Map(); for (const id of ids) for (const i of issuesOf(id)) m.set(i, (m.get(i) || 0) + 1);
    // only a difference that chance would hardly make: at least two standard deviations above the expected count
    return [...m].map(([i, k]) => { const E = ids.length * N.iss.get(i) / N.n; return {i, k, lift: k / E, E}; })
      .filter(x => x.k >= min && x.k - x.E >= 2 * Math.sqrt(x.E)).sort((a, b) => b.lift - a.lift);
  }
  const times = x => x >= 1.95 ? `פי ${x.toFixed(1).replace(".0", "")}` : `${Math.round((x - 1) * 100)}% יותר`;
  function bar(ids) {
    const n = ids.length, by = new Map(); for (const id of ids) { const o = OUT_COLOR[c.byId.get(id).outcome] ? c.byId.get(id).outcome : "לא זוהה"; by.set(o, (by.get(o) || 0) + 1); }
    const parts = [...OUTCOMES, "החלטת ביניים", "לא זוהה"].filter(o => by.get(o));
    return `<div class="mp-bar2" role="img" aria-label="${esc(parts.map(o => `${o} ${pct(by.get(o), n)}%`).join(", "))}">${parts.map(o => `<i style="flex:${by.get(o)};background:${colorOf(o)}" title="${esc(o)} ${pct(by.get(o), n)}%"></i>`).join("")}</div>
      <p class="mp-bar2-k">${parts.filter(o => pct(by.get(o), n) >= 4).map(o => `<span><i style="background:${colorOf(o)}"></i>${esc(o)} ${pct(by.get(o), n)}%</span>`).join("")}</p>`;
  }
  function area() {                      // a short reading of the rulings in view
    const box = $("#mp-area"); if (!box) return;
    if (shown.length < 5) { box.innerHTML = ""; return; }
    const N = national(), top = standout(shown, Math.max(3, Math.round(shown.length * .04))).filter(x => x.lift >= 1.3).slice(0, 3);
    const common = [...shown.reduce((m, id) => { for (const i of issuesOf(id)) m.set(i, (m.get(i) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const tw = [...shown.reduce((m, id) => { const t = P.towns?.[P.tw?.[id]]; if (t) m.set(t, (m.get(t) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1]);
    const ys = shown.map(id => c.byId.get(id).year).filter(Boolean).sort((a, b) => a - b), w = share(shown);
    const rep = new Set(); for (const s of sites.values()) if (s.ids.length > 1 && s.ids.some(id => shown.includes(id)) && (s.how === "p" || s.how === "t")) rep.add(s.k);
    box.innerHTML = `<h3>מה רואים כאן</h3>${bar(shown)}
      ${w.known >= 5 ? `<p>${pct(w.won, w.known)}% מהתביעות שתוצאתן ידועה התקבלו, במלואן או בחלקן.${shown.length < N.n * .9 ? ` בכל הארץ: ${pct(N.won.won, N.won.known)}%.` : ""}</p>` : ""}
      <p><b>נושאים שכיחים:</b> ${common.map(([i, k]) => `<button type="button" class="link" data-mpissue="${esc(i)}">${esc(i)}</button> (${pct(k, shown.length)}%)`).join(" · ")}</p>
      ${top.length && shown.length >= 15 ? `<p><b>בולט כאן יותר מבשאר הארץ:</b> ${top.map(x => `<button type="button" class="link" data-mpissue="${esc(x.i)}">${esc(x.i)}</button> (${times(x.lift)})`).join(" · ")}</p>` : ""}
      ${tw.length > 1 ? `<p><b>יישובים:</b> ${tw.slice(0, 4).map(([t, k]) => `<button type="button" class="link" data-mptown="${esc(t)}">${esc(town(t))}</button> ${nf(k)}`).join(" · ")}${tw.length > 4 ? ` ועוד ${nf(tw.length - 4)}` : ""}</p>` : ""}
      <p class="muted small">${ys.length ? `השנים: ${ys[0]}–${ys[ys.length - 1]}. ` : ""}${rep.size ? `${rep.size === 1 ? "בחלקה אחת" : `ב־${nf(rep.size)} חלקות`} היו כמה הליכים.` : ""}</p>`;
  }
  function towns() {                     // what sets each large town apart: from every placed ruling, not only the current search
    const N = national(), rows = [...N.towns].filter(([, ids]) => ids.length >= 20).sort((a, b) => b[1].length - a[1].length);
    const cards = rows.map(([t, ids]) => {
      const w = share(ids), x = standout(ids)[0], top = x && x.lift >= 1.4 ? x : null;
      const common = [...ids.reduce((m, id) => { for (const i of issuesOf(id)) m.set(i, (m.get(i) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1])[0];
      return `<li><button type="button" class="mp-town" data-mptown="${esc(t)}"${top ? ` data-mpissue="${esc(top.i)}"` : ""}>
        <span class="mp-town-h"><b>${esc(town(t))}</b><span><span class="num">${nf(ids.length)}</span> פסקי דין</span></span>
        ${top ? `<span>בולט: <b>${esc(top.i)}</b>, ${times(top.lift)} מהממוצע</span>` : common ? `<span>הנושא השכיח: <b>${esc(common[0])}</b></span>` : ""}
        <span class="mp-out">${w.known >= 10 ? `${pct(w.won, w.known)}% התקבלו במלואן או בחלקן` : "מעט פסקי דין עם תוצאה ידועה"}</span></button></li>`;
    });
    const rp = new Map(); for (const id of placed()) { const p = P.pts[id]; if (p[2] === "p" || p[2] === "t") { const k = `${p[3]}/${p[4]}`; (rp.get(k) || rp.set(k, []).get(k)).push(id); } }
    const reps = [...rp].filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
    $("#mp-towns").innerHTML = `<h2 id="mp-towns-t">מה מייחד כל עיר</h2>
      <p class="muted">בערים שיש בהן לפחות 20 פסקי דין על המפה: הנושא שמופיע בהן הרבה יותר מאשר בשאר הארץ (רק כשההבדל גדול מכדי להיות מקרי), וכמה מהתביעות התקבלו. בכל הארץ התקבלו ${pct(N.won.won, N.won.known)}% מהתביעות שתוצאתן ידועה. לחיצה מציגה את העיר ומדגישה את הנושא.</p>
      <ol class="mp-towns">${cards.join("")}</ol>
      ${reps.length ? `<h3>בניינים שחזרו אל המפקח</h3><p class="muted">חלקות שבהן ניתנו שלושה פסקי דין או החלטות או יותר. לפעמים זה אותו סכסוך בכמה שלבים, ולפעמים סכסוכים שונים באותו בניין.</p>
      <ol class="mp-docs mp-reps">${reps.map(([k, v]) => { const p = P.pts[v[0]], t = P.towns?.[P.tw?.[v[0]]];
        return `<li><button type="button" class="mp-row" data-mpk="${esc(k)}"><span class="mp-top"><b>${esc([p[5], town(t)].filter(Boolean).join(", ") || `גוש ${p[3]}`)}</b><span><span class="num">${nf(v.length)}</span> פסקי דין</span></span><span class="mp-out">גוש <bdi class="num">${p[3]}</bdi> חלקה <bdi class="num">${p[4]}</bdi></span></button></li>`; }).join("")}</ol>` : ""}
      <p class="muted small">המספרים הם של פסקי הדין שפורסמו ושיש להם מיקום, ולא של כל הסכסוכים בעיר. בעיר עם מעט פסקי דין הבדל יכול להיות מקרי. הנושאים זוהו אוטומטית מתוך פסקי הדין.</p>`;
  }
  async function showTown(t, issue) {
    if (c.hits().label) c.scope();
    await new Promise(r => setTimeout(r, 0));
    if (issue) { V.mode = "issue"; V.issue = issue; V.hide.clear(); controls(); groupsLook(); update(); c.sync(); }
    const pts = national().towns.get(t)?.map(id => P.pts[id]) || []; if (!pts.length) return;
    const xs = pts.map(p => p[0]).sort((a, b) => a - b), ys = pts.map(p => p[1]).sort((a, b) => a - b), k = Math.floor(pts.length * .05);
    pick(null); say("");
    map.fitBounds([[xs[k], ys[k]], [xs[xs.length - 1 - k], ys[ys.length - 1 - k]]], {padding: 40, maxZoom: 15, animate: !c.reduce});
    $("#mp-box").scrollIntoView({block: "nearest", behavior: c.reduce ? "auto" : "smooth"});
  }

  /* ---------- the controls ---------- */
  function controls() {
    for (const b of document.querySelectorAll("[data-mpmode]")) { const on = b.dataset.mpmode === V.mode; b.setAttribute("aria-checked", on); b.classList.toggle("on", on); }
    const box = $("#mp-issue"); box.hidden = V.mode !== "issue";
    if (!box.options.length) {
      const N = national(); box.innerHTML = [...N.iss].sort((a, b) => b[1] - a[1]).map(([i, k]) => `<option value="${esc(i)}">${esc(i)} (${nf(k)})</option>`).join("");
    }
    if (V.mode === "issue") { if (!V.issue) V.issue = box.options[0].value; box.value = V.issue; }
    $("#mp-heat").checked = V.heat; $("#mp-lines").checked = V.lines; $("#mp-3d").checked = V.d3; $("#mp-base").value = V.base;
  }
  function legend() {
    const n = new Map(); for (const id of c.hits().ids) if (P.pts[id]?.[0] != null) { const k = cat(id); n.set(k, (n.get(k) || 0) + 1); }
    $("#mp-legend").setAttribute("aria-label", V.mode === "year" ? "צבע הנקודה לפי שנת פסק הדין. לחיצה מסתירה או מחזירה" : V.mode === "issue" ? "הנושא המודגש מול שאר פסקי הדין. לחיצה מסתירה או מחזירה" : "צבע הנקודה לפי תוצאת ההליך. לחיצה מסתירה או מחזירה");
    $("#mp-legend").innerHTML = cats().filter(k => n.get(k) || V.hide.has(k)).map(k => `<button type="button" data-mpcat="${esc(k)}" aria-pressed="${!V.hide.has(k)}"><i style="background:${catColor(k)}"></i>${esc(k)} <span class="num">${nf(n.get(k) || 0)}</span></button>`).join("")
      + (V.hide.size ? `<button type="button" class="link" data-mpcat="">הצגת הכול</button>` : "");
  }
  function restyle() { V.hide.clear(); controls(); groupsLook(); update(); c.sync(); }

  /* ---------- going to a place ---------- */
  const say = t => { $("#mp-note").textContent = t; };
  async function go(q) {
    q = q.trim(); if (!q) return;
    const x = parseParcel(q); say("");
    if (x) {
      if (!x.bare && c.hits().label && !(x.h && sites.has(`${x.g}/${x.h}`))) c.scope();             // the parcel may be outside the current search
      if (x.h && sites.has(`${x.g}/${x.h}`)) { pick(`${x.g}/${x.h}`); return; }
      const same = [...sites.values()].filter(s => s.g === x.g);
      blocks ??= await fetch(`data/blocks.json?${c.REL}`).then(r => r.json()).catch(() => null);
      const b = blocks?.g.find(r => r[0] === x.g);
      pick(null);
      if (!b) { say(`גוש ${x.g} לא נמצא במפת הגושים.`); return; }
      map.fitBounds([[b[1] / 1e4, b[2] / 1e4], [b[3] / 1e4, b[4] / 1e4]], {padding: 30, maxZoom: 16.5, animate: !c.reduce});
      const n = same.reduce((a, s) => a + s.ids.length, 0);
      say(`${x.h ? `אין במאגר פסק דין על חלקה ${x.h} בגוש ${x.g}. ` : ""}${n ? `בגוש ${x.g} ${n === 1 ? "יש פסק דין אחד" : `יש ${nf(n)} פסקי דין`}.` : `אין במאגר פסקי דין בגוש ${x.g}.`}${blocks.loc[b[5]] ? ` הגוש נמצא באזור ${blocks.loc[b[5]]}.` : ""}`);
      return;
    }
    const norm = s => String(s || "").replace(/[-־–"'׳״.,;:()\/]/g, " ").replace(/\s+/g, " ").trim(), n = norm(q), words = n.split(" ");
    const find = () => {
      const all = [...sites.values()], city = all.filter(s => s.ids.some(id => norm(c.byId.get(id).city) === n));
      return city.length ? city : all.filter(s => s.ids.some(id => { const t = " " + norm((P.pts[id][5] || "") + " " + c.byId.get(id).city) + " "; return words.every(w => t.includes(" " + w)); }));
    };
    if (!/^\s*גוש/.test(q)) for (const [t] of national().towns) if (norm(t) === n || norm(town(t)) === n) { await showTown(t); return; }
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
  $("#mform").addEventListener("submit", e => { e.preventDefault(); if ($("#mq").value.trim()) count("map"); ready().then(() => go($("#mq").value)); });
  $("#mp-near").onclick = () => ready().then(near);
  $("#mp-home").onclick = () => ready().then(() => { pick(null); say(""); map.fitBounds(ISRAEL, {padding: 10, animate: !c.reduce}); });
  $("#view-map").addEventListener("click", e => {
    const t = e.target.closest("[data-mpclose],[data-mpall],[data-mpcat],[data-mpissue],[data-mptown],[data-mpk],[data-mpgush],[data-mpmode]"); if (!t) return;
    const d = t.dataset;
    if ("mpclose" in d) { pick(null); $("#mp-list .mp-row")?.focus({preventScroll: true}); }
    else if ("mpall" in d) c.scope();
    else if ("mpmode" in d) { V.mode = d.mpmode; restyle(); }
    else if ("mpcat" in d) { if (!d.mpcat) V.hide.clear(); else V.hide.has(d.mpcat) ? V.hide.delete(d.mpcat) : V.hide.add(d.mpcat); update(); }
    else if ("mptown" in d) ready().then(() => showTown(d.mptown, d.mpissue));
    else if ("mpissue" in d) { V.mode = "issue"; V.issue = d.mpissue; restyle(); }
    else if ("mpk" in d) ready().then(async () => { if (!sites.has(d.mpk)) { V.hide.clear(); c.scope(); await new Promise(r => setTimeout(r, 0)); update(); } if (sites.has(d.mpk)) { pick(d.mpk); $("#mp-box").scrollIntoView({block: "nearest", behavior: c.reduce ? "auto" : "smooth"}); } });
    else if ("mpgush" in d) { $("#mq").value = `גוש ${d.mpgush}`; go($("#mq").value); }
  });
  $("#mp-issue").onchange = e => { V.issue = e.target.value; restyle(); };
  $("#mp-heat").onchange = e => { V.heat = e.target.checked; if (map) heatZoom(); c.sync(); };
  $("#mp-lines").onchange = e => { V.lines = e.target.checked; for (const l of ["outlines", "parcels"]) if (map?.getLayer(l)) map.setLayoutProperty(l, "visibility", V.lines ? "visible" : "none"); };
  $("#mp-3d").onchange = e => { V.d3 = e.target.checked; if (map) three(); };
  $("#mp-base").innerHTML = Object.entries(BASES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  $("#mp-base").onchange = e => ready().then(() => background(e.target.value));

  return {
    update, parcel: () => P,
    async show({m, at} = {}) {
      const v = /^([\d.]+)\/([\d.]+)\/([\d.]+)((?:\/[^/]+)*)$/.exec(m || ""); if (v && !map) start = [+v[1], +v[3], +v[2]];
      if (v) { const o = v[4].split("/").filter(Boolean); V.heat = !o.includes("h0"); const i = o.find(x => x.startsWith("i:")); V.mode = o.includes("y") ? "year" : i ? "issue" : "out"; V.issue = i ? i.slice(2) : ""; }
      try { await ready(); } catch (e) { console.error(e); $("#mp").innerHTML = `<p class="mp-fail">המפה לא נטענה. בדקו את החיבור לרשת ונסו שוב.</p>`; return; }
      $("#mp-box").dataset.base = V.base;
      controls(); heatZoom(); map.resize(); update();
      if (!$("#mp-towns").childElementCount) towns();
      if (v && map) map.jumpTo({center: [+v[3], +v[2]], zoom: +v[1]});
      if (at) { const s = [...sites.values()].find(x => x.ids.includes(at)); if (s) pick(s.k); }
    },
    state: () => { if (!map || !firstFit) return ""; const p = map.getCenter();
      return `${map.getZoom().toFixed(1)}/${p.lat.toFixed(4)}/${p.lng.toFixed(4)}` + (V.mode === "year" ? "/y" : V.mode === "issue" ? `/i:${V.issue}` : "") + (V.heat ? "" : "/h0"); },
  };
}
