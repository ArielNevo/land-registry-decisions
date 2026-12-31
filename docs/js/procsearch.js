/* Answering questions about the procedures book, without a server. No DOM here: tests/proc_eval.mjs runs the same code in Node.
   1. A question is compared with the prepared questions (written and cited in advance, see scripts/05c_procedures.py). The closest are offered;
      an answer is shown only when the visitor picks its question, or typed one of its wordings.
   2. Independently, sections are ranked by words (BM25, all inflections) and by meaning (vectors of their text and of their plain-language gist).
   3. A question about several things is split: every part, and every party / action / document it names, must be covered by some section. */
import {tokenize} from "./engine.js?v=12";

const DIM = 384;
const rx = s => new RegExp(`(?:^|[^א-ת])(?:[והבלמשכ]{0,3})(?:${s})`);
/** what a question talks about, in the same words the sections are tagged with */
export const CUES = {
  act: {
    "מכר והעברת בעלות": rx("מכר(?![א-ת])|מכיר|למכור|מוכר|נמכר|קונ[הים]|קנ[הוי]|רכיש|רוכש|העבר(?:ת|ה) (?:ה?בעלות|זכויות|זכות|ה?דירה|ה?נכס|ה?מקרקעין)|להעביר (?:את )?(?:ה?בעלות|ה?זכויות|ה?דירה|ה?נכס)"),
    "העברה ללא תמורה": rx("מתנה|ללא תמורה|בלי תמורה"),
    "חכירה ושכירות": rx("חכיר|חוכר|שכירות|שוכר|להחכיר"),
    "משכנתה": rx("משכנת|מישכון|משכון"),
    "הערת אזהרה": rx("הער(?:ה|ת|ות) ה?אזהרה"),
    "הערות אחרות": rx("הער(?:ה|ות) (?:על|בדבר|לפי|תכנונ)|תקנה 2[789]"),
    "זיקת הנאה": rx("זיק(?:ה|ת|ות)|זכות מעבר"),
    "ירושה": rx("ירוש|יורש|צווא|עי?זבון|מוריש|הורש|נפטר|שמת|מת(?![א-ת])|מנוח|הלך לעולמו"),
    "עיקול ושעבוד": rx("עיקול|מעוקל|עוקל|לעקל|שי?עבוד|הוצאה לפועל"),
    "רישום בית משותף": rx("לרשום (?:את ה)?בית משותף|רישום (?:ה)?בית (?:ה)?משותף|לרשום בניין|בית משותף חדש|צו רישום"),
    "תיקון או ביטול צו בית משותף": rx("תיקון (?:ה)?צו|מתקנים (?:את ה)?צו|מבטלים (?:את ה)?צו|מרחיבים דירה|לתקן (?:את ה)?צו|ביטול (?:ה)?צו|הרחבת (?:ה)?דירה|להרחיב|פיצול דירה|תמ.?א|ביטול (?:ה)?בית"),
    "איחוד, חלוקה ופרצלציה": rx("פרצלצי|איחוד|פיצול|חלוק(?:ה|ת) (?:ה)?(?:חלק|מקרקע|קרקע|חדש)|לאחד|לפצל|תצ.?ר|תכנית חלוקה"),
    "חידוש רישום ורישום ראשון": rx("חידוש רישום|לחדש רישום|רישום ראשון|שחזור|שיחזור"),
    "הפקעה ומקרקעי ציבור": rx("הפקע|מופקע|להפקיע|צרכי ציבור|מקרקעי י?יעוד"),
    "תיקון טעות ועדכון פרטים": rx("טעות|טעויות|לתקן (?:שם|פרט|רישום)|מתקנים (?:שם|פרט|רישום)|משנים (?:שם|פרט)|שינוי שם|עדכון פרטי|להחליף (?:מספר|פרט)|מספר (?:ה)?זהות|תעודת (?:ה)?זהות|דרכון"),
    "עיון, נסחים ומידע": rx("נסח|לעיין|עיון|העתק מתיק|צילום תיק|איתור נכס|מסמכים מתיק"),
    "הסדר מקרקעין": rx("הסדר|לוח זכויות|שטר ישן|שיטה ישנה"),
    "סכסוך בבית משותף": rx("סכסוך|כתב הגנה|כתב תביעה|לתבוע"),
    "עררים ופניות": rx("ערר|ערעור|לערער|השגה|תלונה|פני(?:ה|ות) (?:ה)?ציבור|דח(?:ה|ו|תה) (?:לי|את)|נדח"),
  },
  who: {
    "קטין או חסוי": rx("קטינ|קטין|ילד|חסוי|חסויה|פסול דין|מתחת לגיל|אפוטרופוס"),
    "חברה או שותפות": rx("חבר(?:ה|ת|ות)(?! משכנ)|שותפות|תאגיד|בע.?מ|פרוטוקול|מורשי? חתימה"),
    "עמותה או אגודה": rx("עמות|אגוד(?:ה|ת|ות)|מושב|קיבוץ"),
    "רשות מקומית": rx("עירי(?:יה|ה|ית|ת)|רשות מקומית|מועצה|ארנונה|היטל השבחה"),
    "המדינה ורמ\"י": rx("רמ.?י(?![א-ת])|רשות מקרקעי ישראל|מנהל מקרקעי|מינהל|המדינה|משרד ממשלתי"),
    "סוכנות, קק\"ל, עמידר ועמיגור": rx("סוכנות|קק.?ל|קרן קיימת|עמידר|עמיגור"),
    "כנסייה, הקדש ונאמנות": rx("כנסי|הקדש|נאמנות|נאמן"),
    "זר או תושב חוץ": rx("זר(?:ים)?(?![א-ת])|תושב(?:ת|י)? חוץ|אזרח זר|חו.?ל|חוץ לארץ|דרכון|אפוסטיל|קונסול"),
    "יורשים ומנהל עיזבון": rx("יורש|מנהל(?:ת)? (?:ה)?עי?זבון|נפטר|עי?זבון"),
    "בנק או מלווה": rx("בנק|מלווה|חברת ביטוח|הלוואה"),
    "כונס, מפרק או נאמן": rx("כונס|מפרק|פירוק|פשיטת רגל|חדלות|נאמן"),
    "אפוטרופוס כללי ונפקדים": rx("אפוטרופוס הכללי|אפוטרופוס כללי|נפקד|נכס עזוב|אויב"),
    "חברה משכנת": rx("חברה משכנת|חברות משכנות|חברת משכנת|משתכ(?:ן|נים)"),
    "בני זוג": rx("בני? זוג|בת זוג|בעל ואישה|גירוש|גרוש|גרושת|ידועים בציבור|אישתי|אשתי|בעלי(?= [^ה])"),
    "עורך דין או שלוח": rx("עורכ?[יךת]?(?: |־|-)?(?:ה)?דין|עו.?ד(?![א-ת])|שלוח|מיופה"),
  },
  doc: {
    "שטר ואימות חתימה": rx("שטר|אימות|לאמת|חתימ|לחתום|חתם|חתום"),
    "ייפוי כוח": rx("יי?פו[יי]*(?:ת|י)? ?כו?ח|מיופה כו?ח|בלתי חוזר"),
    "תצהיר": rx("תצהיר|הצהרה"),
    "זיהוי הצדדים": rx("תעודת (?:ה)?זהות|מספר (?:ה)?זהות|דרכון|זיהוי"),
    "אישורי מסים": rx("מס (?:שבח|רכישה|רכוש|מכירה)|מיסים|מסים|אישור(?:י)? מס|מיסוי"),
    "אישור רשות מקומית": rx("אישור (?:ה)?(?:עירי|רשות|מועצ)|היטל השבחה|ארנונה|חוב(?:ות)? לעירי"),
    "אישור רמ\"י": rx("אישור (?:של )?רמ.?י|הסכמת רמ.?י"),
    "צו או פסק דין": rx("פסק(?:י)? דין|פס.?ד|צו(?:וים)?(?![א-ת])|בית משפט|בית דין"),
    "תשריט, תקנון ותכנית": rx("תשריט|תקנון|תכנית|תוכנית|הצמד"),
    "אגרה": rx("אגר(?:ה|ות|ת)|כמה עולה|תשלום|לשלם|פטור"),
    "הגשה מקוונת": rx("מקוונ|אינטרנט|דיגיטל|אלקטרונ|מקרקעין ברשת|אונליין|מרחוק"),
    "מסמכים מחו\"ל": rx("חו.?ל|חוץ לארץ|אפוסטיל|קונסול|תרגום|באנגלית"),
    "הסכמות צדדים": rx("הסכמ|מסכים|מסכימ|מתנגד|סירוב|מסרב"),
  },
};
/** tags found in the question, in order of appearance in CUES: [{k, v}] */
export function detect(q) {
  const out = [], t = " " + String(q).replace(/[״"׳']/g, '"') + " ";
  for (const [k, m] of Object.entries(CUES)) for (const [v, re] of Object.entries(m)) if (re.test(t)) out.push({k, v});
  return out;
}

/** pairs of facts that turn an answer round. A question that states one side only is never "the same" as one that states the other side only */
const V = s => new RegExp(`(?:^|[^א-ת])(?:${s})(?![א-ת])`);
export const SIDES = [
  [V("ש?מכר(?:ה|תי|נו|ו)?|[הש]?מוכר(?:ת|ים|ות)?|[הש]?המוכר|ל?מכור|למכור"), V("ש?קנ(?:ה|תה|יתי|ינו|ו)|ש?קונ(?:ה|ים|ות)|ש?רכש(?:ה|תי|נו|ו)?|לקנות|לרכוש")],
  [V("למחוק|מוחק(?:ים|ת)?|מחיקה?ת?|למחיקת|לבטל|מבטל(?:ים|ת)?|ביטול|להסיר|להוריד|מורידים|נמחקת?"), V("לרשום|רושמ(?:ים|ת)|נרשמ?ת?|לרישום|רישום|להוסיף|תירשם|יירשם")],
];
export const sides = q => SIDES.map(([a, b]) => { const t = " " + q + " ", x = a.test(t), y = b.test(t); return x && !y ? 1 : y && !x ? 2 : 0; });

/** a question that asks for a number is answered by a number: "how long is it valid" is not "may I still use it", however close the words */
const ASKS = [/כמה (?:זמן|ימים|שנים|חודשים|שבועות)|(?:^|[^א-ת])(?:ומתי|מתי|עד מתי|ממתי)(?![א-ת])/, /כמה (?:זה )?(?:עולה|גובים|משלמים|לשלם|צריך לשלם|האגרה)|מה (?:גובה )?האגרה/];
export const asked = q => ASKS.map(re => re.test(q));

/** the parts of a compound question; one part when it is simple */
export function clauses(q) {
  const parts = String(q).split(/[?.;!,\n]+|\s(?:וגם|אבל|אולם|וכן|ובנוסף|בנוסף|ואם|כאשר|כש(?=[א-ת]{3})|ו(?=(?:מה|איך|האם|מי|כמה|צריך|אפשר|איזה|אילו|יש)\s))/).map(s => (s || "").trim()).filter(s => tokenize(s).length >= 3);
  return parts.length > 1 ? parts.slice(0, 5) : [];
}

/** vectors packed by scripts/06b_proc_vectors.py: n, mean, scales, (kind, index) per row, 4 bits per dimension */
export class Vectors {
  constructor(buf) {
    const n = new Uint32Array(buf, 0, 1)[0]; let o = 4;
    this.n = n;
    this.M = new Float32Array(buf, o, DIM); o += DIM * 4;
    this.S = new Float32Array(buf, o, n); o += n * 4;
    this.meta = new Uint16Array(buf, o, n * 2); o += n * 4;
    const U = new Uint8Array(buf, o), V = this.V = new Int8Array(n * DIM);
    for (let i = 0; i < n * DIM / 2; i++) { V[2 * i] = (U[i] >> 4) - 8; V[2 * i + 1] = (U[i] & 15) - 8; }
  }
  /** best similarity (-1..1) per item: {text, gist, asks: Map(unit → s), qa: Map(question → s)}; asks = questions that the section answers */
  search(qv) {
    // all vectors of this model share one large direction; similarity is measured on what is left after the mean is taken off
    const {V, S, M, n, meta} = this, out = [new Map(), new Map(), new Map(), new Map()], Q = new Float32Array(DIM);
    let nq = 0; for (let j = 0; j < DIM; j++) { Q[j] = qv[j] - M[j]; nq += Q[j] * Q[j]; }
    nq = Math.sqrt(nq) || 1;
    this.len ??= Float32Array.from({length: n}, (_, i) => { let a = 0; for (let j = i * DIM; j < (i + 1) * DIM; j++) a += V[j] * V[j]; return Math.sqrt(a) || 1; });
    for (let i = 0, o = 0; i < n; i++, o += DIM) {
      let s = 0; for (let j = 0; j < DIM; j++) s += V[o + j] * Q[j];
      s /= nq * this.len[i];
      const m = out[meta[2 * i]], id = meta[2 * i + 1];
      if (!(m.get(id) >= s)) m.set(id, s);
    }
    return {text: out[0], gist: out[1], qa: out[2], asks: out[3]};
  }
}

const STOPQ = new Set("מה מי איך האם כמה איזה אילו צריך אפשר ניתן יש אין לי שלי את של על עם אם או גם כל זה זו הוא היא מותר חייב חייבים רוצה לעשות קורה בטאבו טאבו לשכה הלשכה רשם הרשם נוהל הנוהל לפי לא כן".split(" "));
/** how much each kind of evidence counts when sections are ranked */
export const WEIGHT = {gist: 1.25, asks: 1.5, hit: .1, part: .45};
const ranks = m => [...m.entries()].sort((a, b) => b[1] - a[1]);
/** near: from which score a prepared question is offered; the rest are the weights of that score. doubt, none, text: when the page warns that the rules may be silent */
export const LIMITS = {
  sem: {mix: .3, rests: .2, other: .12, turned: .08, near: .42, clear: .8, doubt: .45, none: .38, text: .28},
  words: {rests: .2, other: .15, turned: .08, near: .3},
};
const spell = s => s.replace(/(משכנת|דוגמ)א(?![א-ת])/g, "$1ה");      // two accepted spellings
const plain = s => spell(s).replace(/["'״׳.,?!:;()]/g, "").replace(/[-–־]/g, " ").replace(/(^| )[בלמ]?ה?טאבו(?= |$)/g, " ").replace(/\s+/g, " ").trim();

export class ProcSearch {
  /** units, qa: from data/proc.json; engine: the word index over units; vec: Vectors or null */
  constructor(units, qa, engine) {
    this.U = units; this.QA = qa; this.E = engine; this.vec = null;
    this.ix = new Map(units.map((u, i) => [u.id, i]));
    this.qtok = qa.map(x => [x.q, ...(x.alts || [])].map(s => new Set(tokenize(s).filter(t => !STOPQ.has(t)).map(stem))));
    const df = new Map(); this.qtok.forEach(v => new Set(v.flatMap(s => [...s])).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
    this.idf = t => Math.log(1 + qa.length / (1 + (df.get(t) || 0)));
  }
  live(i) { const u = this.U[i]; return u.s !== "heading" && u.s !== "cancelled" && u.fo !== "הוחלף" && u.fo !== "פג"; }

  /** how well the words of the question cover a prepared question, and the reverse: 0..1 */
  overlap(q) {
    const T = [...new Set(tokenize(q).filter(t => !STOPQ.has(t)).map(stem))], w = T.reduce((a, t) => a + this.idf(t), 0) || 1;
    return this.qtok.map(vs => Math.max(0, ...vs.map(s => {
      const hit = T.reduce((a, t) => a + (s.has(t) ? this.idf(t) : 0), 0), all = [...s].reduce((a, t) => a + this.idf(t), 0) || 1;
      return 2 * hit / (w + all);
    })));
  }

  /** sections for one piece of text. seen collects the strongest similarity to a question that a section answers, and to its text */
  rank(q, qv, seen) {
    const sc = new Map(), add = (i, s) => sc.set(i, (sc.get(i) || 0) + s), opt = {prefix: true, suffix: true, derive: true, syn: true};
    ranks(this.E.runLoose(q, opt).scores).slice(0, 80).forEach(([i], r) => add(i, (qv ? 2 : 1) / (10 + r)));
    if (qv) {
      const v = this.vec.search(qv), hi = m => ranks(m)[0] || [-1, 0], [top, a] = hi(v.asks);
      if (a > seen.asks) { seen.asks = a; } seen.top ??= [top, a]; seen.text = Math.max(seen.text, hi(v.text)[1], hi(v.gist)[1]);
      ranks(v.text).slice(0, 80).forEach(([i], r) => add(i, 1 / (20 + r)));
      ranks(v.gist).slice(0, 80).forEach(([i], r) => add(i, WEIGHT.gist / (20 + r)));
      ranks(v.asks).slice(0, 80).forEach(([i, s], r) => add(i, WEIGHT.asks / (20 + r) + WEIGHT.hit * Math.max(0, s - .5)));
    }
    return sc;
  }

  /** embed: async texts → vectors, or null when the language model is not available */
  async ask(q, embed = null) {
    const key = t => t.k + t.v, parts = clauses(q), tags = detect(q), vs = embed && this.vec ? await embed([q, ...parts]) : null;
    /* prepared questions. Similar wording does not mean the same case: with one decisive fact changed (the seller died, not the buyer) a question
       scores as high as with none. So an answer is shown only for its own wording; otherwise questions are offered and the visitor confirms */
    const ov = this.overlap(q), sim = vs ? this.vec.search(vs[0]).qa : null, L = sim ? LIMITS.sem : LIMITS.words, T = new Set(tags.map(key));
    this.qwords ??= new Map(this.QA.flatMap((x, i) => [x.q, ...(x.alts || [])].map(w => [plain(w), i])).reverse());
    const own = this.qwords.get(plain(q)), sure = own !== undefined;
    const side = sides(q); this.qside ??= this.QA.map(x => [x.q, ...(x.alts || [])].map(sides));
    const turned = i => side.some((v, k) => v && this.qside[i].every(w => w[k] && w[k] !== v));
    this.qask ??= this.QA.map(x => { const w = [x.q, ...(x.alts || [])].map(asked); return ASKS.map((_, k) => w.some(y => y[k])); });
    const number = asked(q), off = i => number.some((v, k) => v && !this.qask[i][k]);          // it asks how long or how much, and no wording of the prepared question does
    this.qtag ??= this.QA.map(x => new Set(detect([x.q, ...(x.alts || [])].join(" ")).map(key)));
    // a party that every wording of the prepared question names (a minor, a company) is decisive: a general question is not the same as its special case
    const every = k => this.QA.map(x => { const W = [x.q, ...(x.alts || [])].map(w => new Set(detect(w).filter(t => t.k === k).map(key))); return [...W[0]].filter(v => W.every(w => w.has(v))); });
    this.qwho ??= every("who"); this.qact ??= every("act");
    const narrower = i => this.qwho[i].some(k => !T.has(k));
    this.qcite ??= this.QA.map(x => new Set(x.a.flatMap(p => p.c.map(c => c.u))));
    const seen = {asks: 0, text: 0}, sc = this.rank(q, vs?.[0], seen), top = ranks(sc).slice(0, 5), max = top[0]?.[1] || 1;
    const rests = i => Math.max(0, ...top.map(([j, v]) => this.qcite[i].has(this.U[j].id) ? v / max : 0));      // its answer rests on sections that the question itself leads to
    const all = this.QA.map((x, i) => {
      // a prepared question about another act (a lease, when a mortgage was asked about) is another question, however close its words are
      const other = this.qact[i].some(k => !T.has(k)) || tags.some(t => t.k === "act" && !this.qtag[i].has(key(t)));
      return {i, score: (sure && i === own ? 9 : 0) + (sim ? (sim.get(i) ?? 0) + L.mix * ov[i] : ov[i]) + L.rests * rests(i) - (other ? L.other : 0) - (turned(i) || narrower(i) || off(i) ? L.turned : 0)};
    }).sort((a, b) => b.score - a.score);
    const prepared = all.slice(0, sure ? 5 : 4).filter(p => p.score >= L.near), best = prepared[0];
    /* sections */
    parts.forEach((p, k) => { for (const [i, s] of this.rank(p, vs?.[k + 1], seen)) sc.set(i, (sc.get(i) || 0) + WEIGHT.part * s); });
    prepared.forEach((p, r) => this.QA[p.i].a.concat(this.QA[p.i].v || []).flatMap(x => x.c).forEach(c => { const i = this.ix.get(c.u); if (i !== undefined) sc.set(i, (sc.get(i) || 0) + (.04 + .1 * Math.min(.6, p.score - L.near)) / (1 + 2 * r)); }));
    for (const [i, s] of sc) {
      if (!this.live(i)) { sc.delete(i); continue; }
      const u = this.U[i], hit = tags.filter(t => u[t.k].includes(t.v)).length;
      sc.set(i, s * (1 + .12 * Math.min(3, hit)) * (u.s === "pointer" ? .6 : 1) * (u.ty === "אירוע" ? .3 : u.ty === "הודעה תפעולית" ? .75 : 1));
    }
    const order = ranks(sc), picks = [], covered = new Set();
    for (const [i, s] of order.slice(0, 5)) { picks.push({i, s}); tags.forEach(t => this.U[i][t.k].includes(t.v) && covered.add(key(t))); }
    for (const t of tags) {                                              // a named party or document that no section covers yet gets its best section
      if (covered.has(key(t)) || picks.length >= 8) continue;
      const hit = order.slice(0, 60).find(([i]) => this.U[i][t.k].includes(t.v) && !picks.some(p => p.i === i));
      if (hit) { picks.push({i: hit[0], s: hit[1], because: t.v}); tags.forEach(x => this.U[hit[0]][x.k].includes(x.v) && covered.add(key(x))); }
    }
    for (const p of picks) p.tags = tags.filter(t => this.U[p.i][t.k].includes(t.v)).map(t => t.v);
    /* what the prepared answer does not touch */
    const ans = sure ? new Set(this.QA[best.i].a.concat(this.QA[best.i].v || []).flatMap(x => x.c.map(c => c.u))) : new Set();
    const text = sure ? [this.QA[best.i].q, ...(this.QA[best.i].alts || []), this.QA[best.i].s, ...this.QA[best.i].a.map(x => x.t)].join(" ") : "", dt = new Set(detect(text).map(key));
    const missing = sure ? tags.filter(t => !dt.has(key(t)) && ![...ans].some(u => this.U[this.ix.get(u)]?.[t.k].includes(t.v))).map(t => t.v) : [];
    return {q, parts, tags, prepared, sure, picks, missing, related: this.related(picks.slice(0, 5).map(p => p.i), picks), semantic: !!vs, level: sure ? "prepared" : !order.length || vs && seen.asks < L.none && seen.text < L.text && !prepared.some(p => ov[p.i] >= .2) ? "weak" : "sections",
      doubt: !sure && !!vs && (seen.asks < L.doubt && !(best?.score >= L.clear) || number.some(Boolean) && prepared.every(p => off(p.i)))};
  }

  /** sections that the chosen ones point to, or that point to them, and were not chosen themselves */
  related(from, picks) {
    const have = new Set(picks.map(p => p.i)), n = new Map();
    for (const i of from) for (const id of [...this.U[i].r, ...this.U[i].see, ...this.U[i].x]) {
      const j = this.ix.get(id); if (j === undefined || have.has(j) || !this.live(j)) continue;
      n.set(j, [...(n.get(j) || []), i]);
    }
    return [...n.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([i, by]) => ({i, by}));
  }
}

/** what differs between two questions that are worded almost alike, as short pieces of each; null when they are simply different texts */
export function differ(mine, theirs) {
  const W = s => spell(s).split(/[\s,.?!:;()]+/).filter(Boolean), skip = w => (STOPQ.has(w) || w === "מהטאבו") && w !== "לא", a = W(mine), b = W(theirs);
  const A = new Set(a.filter(w => !skip(w)).map(stem)), B = new Set(b.filter(w => !skip(w)).map(stem)), both = [...A].filter(x => B.has(x)).length;
  if (both / Math.min(A.size, B.size) < .5 || both / Math.max(A.size, B.size) < .38) return null;
  const runs = (l, other) => {                          // neighbouring words stay together, with the small words between them
    const out = []; let cur = [], hold = [];
    for (const w of l) if (skip(w)) hold.push(w); else if (other.has(stem(w))) { if (cur.length) out.push(cur.join(" ")); cur = []; hold = []; } else { cur.push(...(cur.length ? hold : []), w); hold = []; }
    return cur.length ? [...out, cur.join(" ")] : out;
  };
  const x = runs(a, B), y = runs(b, A);
  return x.length || y.length ? {mine: x, theirs: y} : null;
}

/** who and what a prepared question takes for granted and the visitor never mentioned: said beside it, so that nobody takes the bank's answer for a private loan */
const GIVEN = [["בנק", /בנק/], ["קטין או חסוי", /קטי|חסוי/, /קטי|חסוי|ילד|אפוטרופ|(?:בן|בת) \d/], ["חברה", /חבר(?:ה|ות|ת)(?![א-ת])|תאגיד|בע"מ/], ["מי שנפטר", /נפטר|מנוח|ירוש|יורש|צווא|עיזבון|עזבון|(?:^|\s)(?:ש?מת|מתה|סבא|סבתא)(?![א-ת])/],
  ["משכנתה", /משכנת|משכנ|הלווא/], ["עיקול", /עיקול|מעוקל/], ["חתימה בחו\"ל", /חו"ל|חוץ לארץ|זר(?![א-ת])|זרה|נוטריון|קונסול|שגריר/], ["פסק דין", /פסק[- ](?:ה)?דין/, /פסק|משפט|שופט|(?:^|\s)[בהל]?צו(?![א-ת])|רבני/], ["ייפוי כוח", /יי?פוי|מיופ/],
  ["חכירה", /חכיר|חוכר|חכור|רמ"י|מינהל/], ["העברה ללא תמורה", /מתנה|תמורה/], ["כונס נכסים או נאמן", /כונס|הוצאה לפועל|פשיטת|פירוק|נאמן/], ["הפקעה", /הפקע|מופקע/], ["הערת אזהרה", /הערת אזהרה/, /הער[הת]/], ["אגודה או עמותה", /אגוד|עמות|קיבוץ|מושב/]];
export const assumes = (mine, x) => GIVEN.filter(([, theirs, said = theirs]) => theirs.test(x.q) && !said.test(mine)).map(g => g[0]).slice(0, 3);

/** light stemming for matching questions with questions: prefixes off, common endings off */
export function stem(t) {
  if (/\d/.test(t)) return t;
  let s = t.replace(/[ךםןףץ]/g, c => ({"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"}[c]));
  if (s.length > 4) s = s.replace(/^(?:וש|וה|ול|וב|ומ|שה|של|שב|כש|לה|מה|ה|ל|ב|ו|ש|מ|כ)(?=[א-ת]{3})/, "");
  if (s.length > 4) s = s.replace(/(?:ימ|ות|ית|יות|הת|ה|ת|י)$/, "");
  return s;
}

/** the sentence of a text that is closest to the question, by words */
export function bestLine(text, q, forms) {
  const T = new Set(tokenize(q).filter(t => !STOPQ.has(t)).map(stem));
  const lines = text.split(/\n|(?<=[.;])\s+(?=[א-ת"(])/).map(s => s.trim()).filter(s => s.length >= 30);
  let best = null, bs = 0;
  for (const l of lines) { const t = tokenize(l).map(stem), n = new Set(t.filter(x => T.has(x))).size, s = n / Math.sqrt(8 + t.length); if (s > bs) { bs = s; best = l; } }
  return best && bs > .25 ? (best.length > 340 ? best.slice(0, best.lastIndexOf(" ", 340)) + "…" : best) : null;
}
