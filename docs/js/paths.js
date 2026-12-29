/* The paths by situation: what the law says, what was ruled, and where to turn. The texts and quotations come from data/paths.json
   and are checked word for word by scripts/05g_paths.py. match() is plain text work, so tests/paths.test.mjs runs it in Node. */
const ICON = {
  drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z"/><path d="M9.5 14.5a2.6 2.6 0 002.6 2.6"/>',
  wall: '<path d="M4 20V9l8-5 8 5v11M4 20h16M4 13h16M4 16.5h16M9 9.5V13M15 13v3.5M9 16.5V20"/>',
  coins: '<circle cx="9" cy="9" r="5"/><path d="M14.5 9.5a5 5 0 11-5 5M9 7v4M7.5 9h3"/>',
  car: '<path d="M4 16v-4l2-5h12l2 5v4M4 12h16M4 16h16M6 16v2.5M18 16v2.5M7.5 14h.01M16.5 14h.01"/>',
  lift: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 3v18M8.5 10l0-3M7.3 8.2L8.5 7l1.2 1.2M15.5 14v3M14.3 15.8l1.2 1.2 1.2-1.2"/>',
  family: '<path d="M4 20V10l8-6 8 6v10z"/><circle cx="9.5" cy="13" r="1.6"/><circle cx="14.5" cy="13" r="1.6"/><path d="M7 20c0-2 1-3.6 2.5-3.6S12 18 12 20c0-2 1-3.6 2.5-3.6S17 18 17 20"/>',
  note: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h4"/><path d="M14.5 15l3 3M17.5 15l-3 3"/>',
  noise: '<path d="M4 10v4h3l5 4V6L7 10zM15.5 9.5a4 4 0 010 5M18 7a8 8 0 010 10"/>',
  people: '<circle cx="12" cy="8" r="2.6"/><circle cx="5.8" cy="10" r="2"/><circle cx="18.2" cy="10" r="2"/><path d="M7.5 19c0-3 2-5 4.5-5s4.5 2 4.5 5M2.8 17.5c0-2 1.2-3.4 3-3.4M21.2 17.5c0-2-1.2-3.4-3-3.4"/>',
  crane: '<path d="M7 21V5M4 21h6M4 7h16M7 5l-2 2M7 5l8 2M17 7v4M15 11h4v3h-4zM13 21v-4h7v4"/>',
  fan: '<rect x="3" y="5" width="18" height="12" rx="2"/><circle cx="9.5" cy="11" r="3.4"/><path d="M9.5 7.6v6.8M6.1 11h6.8M16 9h2.5M16 13h2.5M7 17v2M17 17v2"/>',
  key: '<circle cx="8" cy="8" r="4.5"/><path d="M11.2 11.2L20 20M16.5 16.5l2.4-2.4M13.8 13.8l2-2"/>',
  scales: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.6 6a2.7 2.7 0 005.2 0zM19 7l-2.6 6a2.7 2.7 0 005.2 0z"/>',
  stop: '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7.5v5.5M12 16.5h.01"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

/** the situation a question tells about; the first that fits, from the most specific. Questions about registering go to the procedures instead */
const CUE = [
  ["claim", /(?:איך|כמה|איפה|היכן|אפשר|רוצה|מתי|תוך).*(?:תביעה|לתבוע|תובעים|ערעור|לערער|מערערים).*מפקח|(?:ערעור|לערער|מערערים).*מפקח|מפקח.*(?:כמה עולה|אגרה)/],
  ["tama", /תמא ?-?38|תמא(?![א-ת])|חוק החיזוק|חיזוק (?:ה)?(?:בניין|בית|מבנ)|פינוי.?בינוי|התחדשות עירונית|(?:דייר|שכן) סרבן/],
  ["leak", /נזיל|נוזל|רטיב|דליפ|דולפ|דולף|עובש|איטום|טפטו|מטפטפ|(?:תיקון|לתקן|תיקנ).*(?<![א-ת])ה?גג|(?:צינור|צנרת).*(?:התפוצצ|התפוצץ|פיצוץ|שבור)/],
  ["aircon", /(?:^|[^א-ת])[הבלמשו]{0,2}(?:מזגנ?ים|מזגן|מזגני)(?![א-ת])|דודי? ?ה?שמש|קולטים|סולארי|פוטו-?וולטאי|אנטנה|צלחת לווין|(?:^|[^א-ת])ה?(?:שלט|שלטים|שילוט)(?![א-ת])/],
  ["nuisance", /רעש|מרעיש|(?:^|[^א-ת])[הו]?כלב(?:ים)?(?![א-ת])|חתול|(?:^|[^א-ת])[הו]?ריח(?![א-ת])|מסריח|איירב|airbnb|השכרה לטווח קצר|גן ילדים|פעוטון|עסק בדירה|מעשנ|עישון|מצלמ/i],
  ["lift", /(?:^|[^א-ת])[הבלמשו]{0,2}מעלית/],
  ["parking", /(?:^|[^א-ת])[הבלמשו]{0,2}(?:חנ(?:י)?ה|חניות|חנייה|חניית|חניון|חונה|חונים)(?![א-ת])/],
  ["committee", /(?:מפטר[א-ת]*|לפטר|מחליפ[א-ת]*|להחליף|החלפת|בוחר[א-ת]*|לבחור|מינוי|מינויי|למנות|אין|בלי|הדחת|להדיח) (?:את )?ה?(?:ועד|נציגות)|(?:^|[^א-ת])[הבלמש]?(?:אסיפ|אספ)(?:ה|ת)(?![א-ת])|תקנון|נציגות הבית/],
  ["fees", /ועד (?:ה)?בית|דמי ועד|מיסי ועד|לוועד|לועד|(?:^|[^א-ת])ה?ועד(?![א-ת])/],
  ["oldnote", /(?:הער(?:ה|ת|ות) ה?אזהרה|עיקול|משכנת).*(?:למחוק|מחיק|מוחק|ישנ|להסיר|להוריד|מוריד|לבטל|תקוע|מלפני|עדיין)|(?:למחוק|מחיק|מוחק|להסיר|להוריד|לבטל|סיימ[א-ת]* לשלם).*(?:הער(?:ה|ת|ות) ה?אזהרה|עיקול|משכנת)/],
  ["refused", /(?:רשם|לשכה|לשכת|טאבו).*(?:סירב|מסרב|דחה|דחתה|דוחה|לא מוכנ)|(?:סירב|מסרב|דחו|דחתה).*(?:לרשום|רישום|רשם)|(?:^|[^א-ת])[הבל]?ערר(?![א-ת])|עוררים/],
  ["unreg", /לא (?:נרשמ|רשומ|רשם|רשמו)/],
  ["heir", /ירשתי|ירשנו|ירוש|יורש|צווא|עי?זבון|^(?!.*(?:מוכר|קונה|קניתי|קנינו)).*נפטר(?:ה|ו)?(?![א-ת])/],
  ["built", /(?:שכ[נן]|דייר|בעל דירה).*(?:בנה|בונה|סגר|השתלט|תפס|פלש|הרחיב|גדר|מחסן|פרגולה|(?:חצר|גג|חדר ה?מדרגות|לובי))|(?:בני|סגיר|לסגור|השתלטות|פליש|הרחב|לפצל|פיצול|פיצל|חילק).*(?:רכוש|חצר|גג|מרפסת|לובי|מדרגות|הסכמ|שכ[נן])|(?:לפצל|פיצול|פיצל[א-ת]*|מפצל|חילק[א-ת]*) (?:את )?ה?דירה|דירה.*(?:פיצל|פוצל|חילק[א-ת]* אותה|מחולקת)|(?:חצר|גג|מחסן|לובי).*שכ[נן]|(?:חצר|גג|לובי|חדר מדרגות) (?:ה)?משות/],
];
export const match = q => { const t = String(q || "").slice(0, 600).replace(/[״"׳']/g, ""); return CUE.find(([, re]) => re.test(t))?.[0] || null; };

const LINK = (h, t) => `<a href="${h}" target="_blank" rel="noopener">${t}</a>`;
const GO = {
  claim: [
    `<b>קוראים את תקנון הבית.</b> אם נרשם תקנון מוסכם, הוא יכול לקבוע אחרת. ${LINK("https://www.gov.il/he/service/land_registration_extract", "נסח רישום")} מראה מה רשום.`,
    `<b>מגישים תביעה.</b> ${LINK("https://www.gov.il/he/service/condominiums-supervisor-claims", "תביעה למפקח על רישום מקרקעין")}, בלשכה שבה הבית רשום. בכתב התביעה כותבים את הכתובת, הגוש והחלקה ומספר הדירות.`,
    `<b>אם לא מסכימים להחלטה.</b> אפשר לערער לבית המשפט המחוזי בתוך 45 ימים מיום שהומצאה.`],
  register: [
    `<b>בודקים מה רשום.</b> מזמינים ${LINK("https://www.gov.il/he/service/land_registration_extract", "נסח רישום")}. כל אדם רשאי להזמין.`,
    `<b>בודקים מה צריך להגיש.</b> התשובות שלמעלה מפרטות את המסמכים, עם הציטוט מהנוהל.`,
    `<b>אם הרשם מסרב.</b> אפשר להגיש ${LINK("https://www.gov.il/he/service/tabu-appeal-submission", "ערר לממונה על המרשם")} בתוך 15 ימים מיום שנמסרה ההחלטה.`],
  appeal: [
    `<b>בודקים את המועד.</b> עוררים בתוך 15 ימים מיום שנמסרה ההחלטה. הממונה על המרשם רשאי להאריך את המועד.`,
    `<b>מגישים.</b> ${LINK("https://www.gov.il/he/service/tabu-appeal-submission", "ערר לממונה על המרשם")}, עם נימוקים ועם המסמכים.`,
    `<b>והלאה.</b> על החלטת הממונה אפשר לערער לבית המשפט המחוזי בתוך 15 ימים.`],
};
const OUT = {"התקבלה": "var(--ok)", "התקבלה בחלקה": "var(--part)", "נדחתה": "var(--bad)"};

/** c: {json, esc, nf, title(id), filter(path), sync} from main.js */
export function createPaths(c) {
  const {esc, nf} = c, $ = s => document.querySelector(s);
  let P = null, cur = "";
  const load = async () => P ??= await c.json("paths.json");
  const law = ids => (ids || []).map(i => `<a href="#doc=${i}" data-open="${i}" class="pa-law">${esc(c.title(i).replace(/:.*/, ""))}</a>`).join(" ");
  const said = s => `<li>${s.h ? `<b>${esc(s.h)}</b>` : ""}<blockquote>"${esc(s.q)}"</blockquote><a href="#doc=${esc(s.d)}" data-open="${esc(s.d)}" data-mark="${esc(s.q)}">${esc(s.k)}${s.y ? `, ${s.y}` : ""}: ${esc(c.title(s.d))}</a></li>`;
  const cards = (l, on) => l.map(p => `<button type="button" class="pa-card${p.id === on ? " on" : ""}" data-path="${p.id}"${p.id === on ? ` aria-current="page"` : ""}>${svg(p.icon)}<span><b>${esc(p.title)}</b><small>${esc(p.sub)}</small></span></button>`).join("");
  function page(p) {
    const known = (p.o || []).reduce((a, [, n]) => a + n, 0), what = p.src === "appeals" ? "ההחלטות בעררים" : "פסקי הדין";
    return `<h2 class="pa-h">מה חשוב לדעת</h2><p class="pa-lead">${esc(p.lead)}</p>
      ${p.rules.length ? `<ul class="pa-rules">${p.rules.map(r => `<li>${esc(r.t)} ${law(r.law)}${r.link ? LINK(esc(r.link[1]), esc(r.link[0])) : ""}</li>`).join("")}${p.extra ? `<li>${esc(p.extra)} ${law(p.extraLaw)}</li>` : ""}</ul>` : ""}
      ${p.qs?.length ? `<h2 class="pa-h">שאלות שיש להן תשובה מהנהלים</h2><p class="small muted">בוחרים את השאלה שמתארת את המקרה שלכם. פרט אחד שונה יכול לשנות את התשובה.</p><ul class="pa-qs">${p.qs.map(q => `<li><button type="button" data-pask="${esc(q)}">${esc(q)}</button></li>`).join("")}</ul>` : ""}
      ${p.said.length ? `<h2 class="pa-h">מה נפסק</h2><ul class="pa-said">${p.said.map(said).join("")}</ul>` : ""}
      ${p.n ? `<div class="pa-num"><p><b>${nf(p.n)}</b> ${p.src === "appeals" ? "החלטות בעררים" : "פסקי דין"} בנושא נמצאים במאגר.${p.stat ? " " + esc(p.stat) : ""}</p>
        ${known ? `<div class="obar" aria-hidden="true">${p.o.filter(x => x[1]).map(([o, n]) => `<span style="width:${100 * n / known}%;background:${OUT[o]}"></span>`).join("")}</div><p class="small muted">${p.o.map(([o, n]) => `<i style="background:${OUT[o]}" aria-hidden="true"></i>${o}: ${nf(n)}`).join(" ")}. אלה רק ההחלטות שפורסמו ושתוצאתן זוהתה, ולכן אי אפשר ללמוד מהן על הסיכוי של מקרה אחר.</p>` : ""}
        <div class="pa-acts"><button type="button" class="btn primary" data-pathall="${p.id}">כל ${what} בנושא</button> <button type="button" class="btn" data-ask="${esc(p.ask)}">חיפוש מקרה דומה</button></div></div>`
        : `<div class="pa-acts"><button type="button" class="btn" data-ask="${esc(p.ask)}">חיפוש מקרה דומה</button></div>`}
      <h2 class="pa-h">מה עושים עכשיו</h2><ol class="pa-go">${GO[p.go].map(x => `<li>${x}</li>`).join("")}</ol>
      <p class="extract-note">זה מידע כללי ולא ייעוץ משפטי. הציטוטים מועתקים מילה במילה, ומודל שפה בחר אותם. משפטנים לא בדקו את הבחירה. לפני שפועלים כדאי לפתוח את המסמך המלא, ובמקרה מורכב להתייעץ עם עורך דין.</p>`;
  }
  return {
    state: () => cur, load, get: id => P?.find(p => p.id === id),
    async home(box) { box.innerHTML = cards(await load()); },
    async show(id) {
      const l = await load(), p = l.find(x => x.id === id); cur = p ? id : "";
      $("#pa-title").textContent = p ? p.title : "מה קרה אצלכם?";
      $("#pa-sub").textContent = p ? p.sub : "בוחרים את המצב שלכם, ורואים מה קובע החוק, מה נפסק ולאן פונים.";
      $("#pa-page").innerHTML = p ? page(p) : "";
      $("#pa-more").hidden = !p; $("#pa-cards").innerHTML = cards(p ? l.filter(x => x !== p) : l);
      return p;
    },
    /** the short form shown above search results, with the ruling closest to the question (near: a list of texts → their places, closest first) */
    async brief(id, near, q) {
      const p = this.get(id); if (!p) return "";
      const pick = async (l, n, text) => {                     // a line kept for one case (when) is shown only for it, and then it comes first
        const own = l.filter(x => x.when && new RegExp(x.when).test(q)), any = l.filter(x => !x.when && !(x.not && new RegExp(x.not).test(q))), rest = any.length > 1 ? (await near(any.map(text))).map(i => any[i]) : any;
        const got = new Set([...own, ...rest.filter(x => x.first), ...rest].slice(0, n)); return l.filter(x => got.has(x));
      };
      const rules = await pick(p.rules, 2, r => r.t), [s] = await pick(p.said, 1, s => `${s.h || ""} ${s.q}`);
      return `<section class="pa-brief" aria-label="מסלול: ${esc(p.title)}">${svg(p.icon)}<div><h3>${esc(p.title)}</h3><p>${esc(p.lead)}</p>${rules.map(r => `<p>${esc(r.t)} ${law(r.law)}${r.link ? LINK(esc(r.link[1]), esc(r.link[0])) : ""}</p>`).join("")}${s ? `<div class="pa-one">${s.h ? `<b>${esc(s.h)}</b>` : ""}<blockquote>"${esc(s.q)}"</blockquote><a href="#doc=${esc(s.d)}" data-open="${esc(s.d)}" data-mark="${esc(s.q)}">${esc(s.k)}${s.y ? `, ${s.y}` : ""}: ${esc(c.title(s.d))}</a></div>` : ""}<button type="button" class="btn small-btn" data-path="${p.id}">מה נפסק ומה עושים</button></div></section>`;
    },
  };
}
