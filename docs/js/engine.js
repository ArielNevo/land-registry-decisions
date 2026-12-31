/* Lexical search engine over a prebuilt inverted index (scripts/05b_build_index.py): BM25 over title / head / full text.
   Hebrew morphology without a dictionary: prefix clusters (ו/ה/ב/ל/מ/ש/כ), inflection suffixes and derived forms
   (דייר → הדיירים, לדיירת), "=word" for one exact form only; exact phrases, OR / NOT, wildcard, fuzzy.
   Every query term reports the forms it matched (hl.forms), so the UI can show them. */
import {SPELL, SAY, TURNS} from "./lexicon.js?v=12";
export const PREFIXES = ["וכש","וש","וה","וב","ול","ומ","וכ","שה","שב","של","שמ","מה","בה","לה","כש","כה","ו","ה","ב","ל","מ","ש","כ"];
const STOP = new Set("של על את עם אל אם כי לא גם או אך רק זה זו זאת הוא היא הם הן כל כמו בין לפי אשר היה היתה יש אין כך כן עוד מה מי איך האם למה לי לנו לו שלי שלנו שלו שלה אני אנחנו אותי אותו אותה אבל כדי הזה הזאת".split(" "));
const TOKEN_RE = /[א-תa-z0-9]+(?:["'][א-ת]+)?/g;
export const LETTER = "[\\u05D0-\\u05EAa-zA-Z0-9]";
const FIELD_W = [3.0, 1.6, 1.0], SYN = .6, TURN = .5;            // what a close word is worth, next to the visitor's own
const fold = s => s.replace(/[ךםןףץ]/g, c => ({"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"}[c]));
// inflection endings tried after a query word (final letters folded): plural, feminine, possessive
const SUFFIXES = ["", "ה", "ת", "ים", "ות", "ית", "יות", "יים", "י", "ו", "יו", "יה", "יהם", "יהן", "ני", "נו", "ך", "כם", "כן", "הם", "הן", "תו", "תה", "תי", "תם", "תן", "ותיו", "ותיה", "ותיהם"].map(fold);
const SPELLS = new Map(SPELL.flatMap(l => { const w = l.split(" "); return w.map(x => [fold(x), w.filter(y => y !== x)]); }));
const SAYS = new Map(); for (const [from, to] of SAY) for (const w of from.split(" ")) SAYS.set(fold(w), [...(SAYS.get(fold(w)) || []), ...to.split(" ").filter(x => x !== w)]);
// what may remain after a prefix is cut but is another word altogether: שאלה → אלה, מוכן → וכן
const NOT_A_STEM = new Set("אלה אלו וכן אשר אותו אותה אותם יתר ידי לאה כאן שהו היה יכול פני שביל יא פי עשר שלמות אז עולם סדר ידו".split(" "));
// the article disappears after ב/ל/כ: להעברה is ל+העברה, never ל+ה+עברה
const CUT = PREFIXES.filter(p => !["בה", "לה", "כה"].includes(p));
/** singular and plural of words whose ending is replaced, not added to (folded letters): ביצה → ביצים, דירה → דירות and דירת, דירות → דירה, שכנים → שכן */
export function numberForms(term) {
  const f = fold(term), cut = n => f.slice(0, -n), join = (s, xs) => s.length < 3 ? [] : xs.map(x => s + fold(x));
  if (/ה$/.test(f)) return join(cut(1), ["ת", "ות", "ים", "תי", "תו", "תם", "תנו", "ותי", "ותיו", "ותיה", "ותיהם", "ותינו"]);
  if (/ות$/.test(f) && !/יות$/.test(f)) return join(cut(2), ["ה", "ת", "ים"]);
  if (/ימ$/.test(f)) return join(cut(2), ["", "ה", "ות", "י"]);
  return [];
}
export const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const normalize = s => String(s || "").replace(/[֑-ׇ]/g, "").replace(/״/g, '"').replace(/׳/g, "'").replace(/[־–]/g, " ").toLowerCase();
export const tokenize = s => (normalize(s).match(TOKEN_RE) || []).map(t => t.replace(/["']/g, ""));

async function gunzip(buf) {
  const u = new Uint8Array(buf);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return buf;                     // already decompressed by the server
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export class Engine {
  constructor(docs) { this.D = docs; this.N = docs.length; this.ready = false; this.cache = new Map(); this.positions = null; }

  /** opens index.bin: lengths, vocabulary and postings. Nothing is decoded until a word is searched. */
  async open(buf) {
    const b = await gunzip(buf), v = new DataView(b), U = new Uint8Array(b);
    if (v.getUint32(0, true) !== 0x5AB01) throw new Error("bad index");
    const [nd, nt, wl, pl] = [4, 8, 12, 16].map(o => v.getUint32(o, true));
    if (nd !== this.N) throw new Error(`index has ${nd} documents, the site has ${this.N}`);
    let o = 24;
    this.len = new Uint32Array(b.slice(o, o + nd * 12)); o += nd * 12;
    this.words = new TextDecoder().decode(U.subarray(o, o + wl)).split("\n"); o += wl;
    this.off = new Uint32Array(nt + 1);
    const end = o + pl;
    for (let i = 0; i < nt; i++) { let x = 0, s = 0, c; do { c = U[o++]; x |= (c & 127) << s; s += 7; } while (c > 127); this.off[i + 1] = this.off[i] + x; }
    if (o !== end) throw new Error("bad index lengths");
    this.P = U.subarray(o);
    this.folded = this.words.map(fold);
    this.id = new Map(this.words.map((w, i) => [w, i]));
    this.avg = [0, 1, 2].map(f => { let s = 0; for (let d = 0; d < nd; d++) s += this.len[d * 3 + f]; return s / nd || 1; });
    this.ready = true;
  }

  async openPositions(buf) {
    const b = await gunzip(buf), v = new DataView(b), U = new Uint8Array(b);
    if (v.getUint32(0, true) !== 0x5AB02) throw new Error("bad positions");
    const off = new Uint32Array(this.words.length + 1);
    let o = 8;
    for (let i = 0; i < this.words.length; i++) { let x = 0, s = 0, c; do { c = U[o++]; x += (c & 127) * 2 ** s; s += 7; } while (c > 127); off[i + 1] = off[i] + x; }
    this.positions = {off, Q: U.subarray(o)};
  }

  has(w) { return this.id.has(w); }
  /** number of documents that contain the word form */
  df(w) { const i = this.id.get(w); if (i === undefined) return 0; let o = this.off[i], x = 0, s = 0, c; do { c = this.P[o++]; x |= (c & 127) << s; s += 7; } while (c > 127); return x; }
  /** document frequency of a word with its prefixes, for the "did you mean" check */
  dfAll(w) { let n = this.df(w); for (const p of PREFIXES) n += this.df(p + w); return n; }

  /** postings of one word form: {d: documents, c: codes}; code = frequency in the text << 2 | in head << 1 | in title */
  post(w) {
    const i = this.id.get(w); if (i === undefined) return null;
    let r = this.cache.get(i); if (r) return r;
    let o = this.off[i];
    const P = this.P, vi = () => { let x = 0, s = 0, c; do { c = P[o++]; x |= (c & 127) << s; s += 7; } while (c > 127); return x; };
    const n = vi(), d = new Uint32Array(n), c = new Uint32Array(n);
    let last = -1;
    for (let k = 0; k < n; k++) { last += vi() + 1; d[k] = last; c[k] = vi(); }
    r = {d, c};
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(i, r);
    return r;
  }

  /** positions of a word form in the text of the given documents: Map(doc → Uint32Array) */
  posOf(w, only) {
    const i = this.id.get(w), out = new Map(); if (i === undefined || !this.positions) return out;
    const {d, c} = this.post(w), Q = this.positions.Q;
    let o = this.positions.off[i];
    for (let k = 0; k < d.length; k++) {
      const tf = c[k] >> 2, keep = !only || only.has(d[k]), a = keep ? new Uint32Array(tf) : null;
      let p = 0;
      for (let j = 0; j < tf; j++) { let x = 0, s = 0, b; do { b = Q[o++]; x |= (b & 127) << s; s += 7; } while (b > 127); p += x; if (keep) a[j] = p; }
      if (keep && tf) out.set(d[k], a);
    }
    return out;
  }

  /** index range of vocabulary words whose folded form starts with p */
  range(p) {
    const F = this.folded; let lo = 0, hi = F.length;
    while (lo < hi) { const m = (lo + hi) >> 1; F[m] < p ? lo = m + 1 : hi = m; }
    const a = lo, q = p + "￿"; hi = F.length;
    while (lo < hi) { const m = (lo + hi) >> 1; F[m] < q ? lo = m + 1 : hi = m; }
    return [a, lo];
  }

  /** words whose text contains the term inside a longer word ("תתחלקה" for "חלקה") */
  substring(term) {
    const out = new Map(), t = normalize(term).replace(/["'*]/g, "");
    if (t.length < 3) return out;
    for (const w of this.words) if (w.length > t.length && w.includes(t)) { const {d, c} = this.post(w); d.forEach((x, k) => out.set(x, (out.get(x) || 0) + Math.max(1, c[k] >> 2))); }
    return out;
  }

  /** the word a query term carries after its prefix: מהגג → גג, שפרש → פרש. Null when the first letter belongs to the word itself
      (מכתב, בקשה, שכר): such a word takes prefixes of its own in the documents, and what remains is rarely met with several prefixes */
  stem(term) {
    const kept = (this.stems ??= new Map()).get(term); if (kept !== undefined) return kept;
    const own = this.df(term), known = t => SAYS.has(fold(t)) || SPELLS.has(fold(t)); let best = null, bn = 0;
    const whole = known(term) || STOP.has(term) || this.df("ה" + term) >= 3 || this.df("ב" + term) + this.df("ל" + term) >= 3;
    if (!whole && /^[א-ת]{4,}$/.test(term)) for (const p of CUT) {
      const r = term.slice(p.length), n = this.df(r);
      if (!term.startsWith(p) || r.length < 2 || NOT_A_STEM.has(r) || STOP.has(r)) continue;
      if (!known(r) && (n < 3 || n < own * (p === "מ" ? 4 : .25) || ["ה", "ב", "ל", "ו", "ש", "מ", "וה"].filter(x => this.has(x + r)).length < 3)) continue;
      if (n > bn || known(r) && !best) { best = r; bn = n; }
    }
    this.stems.set(term, best);
    return best;
  }

  /** the documents' words for what was typed (lexicon.js), in all their forms and without those already searched */
  close(term, opt, have = new Set()) {
    const words = !opt.syn || opt.exactForm ? [] : SAYS.get(fold(term)) || SAYS.get(fold(opt.prefix && this.stem(term) || "")) || this.typo(term, have), out = new Set();
    for (const w of words) for (const t of this.forms(w, {...opt, derive: false, fuzzy: false, swap: false})) if (!have.has(t)) out.add(t);
    return out;
  }

  /** a word that no document has, in any form: probably a slip of the hand. The nearest common word is searched too */
  typo(term, have) {
    if (have.size || term.length < 4 || !/^[א-ת]+$/.test(term)) return [];
    const kept = (this.typos ??= new Map()).get(term); if (kept) return kept;
    if ((this.guesses = (this.guesses || 0) + 1) > 8) return [];                       // every guess reads the whole vocabulary: a few in one question are enough
    const w = this.suggest(term), r = w && this.df(w) >= 8 && lev(term, w, 2) <= (term.length > 6 ? 2 : 1) ? [w] : [];
    this.typos.set(term, r); return r;
  }

  /** every form of a query term: as typed, after its prefix, and in its other spelling */
  expand(term, opt) {
    const out = this.forms(term, opt); if (opt.exactForm || term.endsWith("*")) return out;
    const st = opt.prefix && opt.stem !== false ? this.stem(term) : null;
    if (st) for (const t of this.forms(st, opt)) out.add(t);
    for (const w of SPELLS.get(fold(st || term)) || []) for (const t of this.forms(w, opt)) out.add(t);
    return out;
  }

  forms(term, opt) {
    const out = new Set(), heb = /^[א-ת]+$/.test(term.replace("*", "")), F = this.folded, W = this.words;
    if (opt.exactForm) { if (this.has(term)) out.add(term); return out; }
    const pre = opt.prefix && heb ? ["", ...PREFIXES] : [""];
    if (term.endsWith("*")) {
      const p = fold(term.slice(0, -1)); if (p.length < 2) return out;
      for (const x of pre) { const [a, b] = this.range(fold(x) + p); for (let i = a; i < b; i++) out.add(W[i]); }
      return out;
    }
    if (this.has(term)) out.add(term);
    for (const p of pre) if (this.has(p + term)) out.add(p + term);
    const f = fold(term);
    if (opt.suffix !== false && heb && term.length >= 2) {
      for (const p of pre) for (const v of [...SUFFIXES.map(s => f + s), ...(opt.swap === false ? [] : numberForms(term))]) {
        const k = p + v; let [a] = this.range(k);
        for (; a < F.length && F[a] === k; a++) out.add(W[a]);
      }
    }
    // derived forms: the same stem followed by up to 5 more letters (רישום → רישומיהם)
    if (opt.derive !== false && heb && term.length >= 5) for (const p of pre) {
      const k = p + f, [a, b] = this.range(k);
      for (let i = a; i < b; i++) if (F[i].length - k.length <= 5) out.add(W[i]);
    }
    if (opt.fuzzy && term.length >= 4) {
      const max = term.length >= 8 ? 2 : 1;
      for (const w of W) {
        if (Math.abs(w.length - term.length) <= max && lev(term, w, max) <= max) out.add(w);
        else if (opt.prefix) for (const p of PREFIXES) if (w.startsWith(p) && Math.abs(w.length - p.length - term.length) <= max && lev(term, w.slice(p.length), max) <= max) { out.add(w); break; }
      }
    }
    return out;
  }

  /** closest frequent corpus word, for "did you mean" */
  suggest(term) {
    if (!term || term.length < 3) return null;
    let best = null, bd = 3, bn = 0;
    for (const w of this.words) {
      if (Math.abs(w.length - term.length) > 2 || /\d/.test(w)) continue;
      const d = lev(term, w, 2);
      if (d === 0 || d > 2 || d > bd) continue;
      const n = this.df(w);
      if (n < 3) continue;
      if (d < bd || n > bn) { best = w; bd = d; bn = n; }
    }
    return best;
  }

  parse(q) {
    const groups = [], neg = [];
    const re = /(-|NOT\s+)?(?:(כותרת|title|תקציר|head):)?(=)?("([^"]+)"|\S+)/gi;
    let m, pendingOr = false;
    q = q.replace(/([א-ת])"([א-ת])(?![א-ת])/g, "$1״$2");            // תמ"א, ת"א: an abbreviation, not a quote
    while ((m = re.exec(q))) {
      const raw = m[4], eq = !!m[3];
      if (/^(OR|\||או)$/i.test(raw) && !m[1] && !eq) { pendingOr = true; continue; }
      const isNeg = !!m[1];
      const field = m[2] ? (/^(כותרת|title)$/i.test(m[2]) ? 0 : 1) : null;
      let atom;
      if (m[5] !== undefined) {
        const toks = tokenize(m[5]); if (!toks.length) continue;
        atom = toks.length === 1 ? {type: "term", v: toks[0], field, eq} : {type: "phrase", v: toks, field};
      } else {
        const star = raw.endsWith("*"), toks = tokenize(raw);
        if (!toks.length) continue;
        atom = toks.length > 1 ? {type: "phrase", v: toks, field} : {type: "term", v: toks[0] + (star ? "*" : ""), field, eq};
      }
      if (isNeg) { neg.push(atom); pendingOr = false; continue; }
      if (pendingOr && groups.length) groups[groups.length - 1].push(atom); else groups.push([atom]);
      pendingOr = false;
    }
    const kept = groups.filter(g => !(g.length === 1 && g[0].type === "term" && STOP.has(g[0].v)));
    return {groups: kept.length ? kept : groups, neg};
  }

  /** a phrase needs the positions file; the caller loads it before run() */
  needsPositions(q) { const {groups, neg} = this.parse(q); return [...groups.flat(), ...neg].some(a => a.type === "phrase"); }

  fieldsFor(atom, glob) {
    if (atom.field === 0 || glob === "title") return [0];
    if (atom.field === 1 || glob === "head") return [0, 1];
    return [0, 1, 2];
  }

  /** forms with another ending (`far`) are found, but count for half: some of them are other words (חלקה → חלקים) */
  scoreTokens(tokens, fields, hl, far = new Set()) {
    const tf = new Map(), occ = new Map(), [f0, f1, f2] = [0, 1, 2].map(f => fields.includes(f));
    for (const t of tokens) {
      const p = this.post(t), w = far.has(t) ? .5 : 1; if (!p) continue;
      for (let k = 0; k < p.d.length; k++) {
        const c = p.c[k], a = f0 ? c & 1 : 0, b = f1 ? c >> 1 & 1 : 0, n = f2 ? c >> 2 : 0;
        if (!a && !b && !n) continue;
        let s = tf.get(p.d[k]); if (!s) tf.set(p.d[k], s = [0, 0, 0]);
        s[0] = Math.max(s[0], a * w); s[1] += b * w; s[2] += n * w; occ.set(p.d[k], (occ.get(p.d[k]) || 0) + n);
      }
    }
    const df = tf.size, idf = Math.log(1 + (this.N - df + .5) / (df + .5)), out = new Map();
    for (const [d, s] of tf) {
      let sc = 0;
      for (const f of fields) {
        if (!s[f]) continue;
        const k1 = 1.2, b = .75, L = this.len[d * 3 + f] / this.avg[f];
        sc += FIELD_W[f] * idf * s[f] * (k1 + 1) / (s[f] + k1 * (1 - b + b * L));
      }
      out.set(d, sc);
      if (hl.occ) hl.occ.set(d, (hl.occ.get(d) || 0) + occ.get(d));
    }
    return out;
  }

  phraseRe(toks, opt) {
    const first = opt.prefix ? `(?:${PREFIXES.map(reEsc).join("|")})?` : "";
    const w = t => reEsc(t).split("").join("[\"']?");                  // תמא matches תמ"א
    return new RegExp(`(?<!${LETTER})${first}${toks.map(w).join("[\\s\\p{P}]+")}(?!${LETTER})`, "gu");
  }

  evalPhrase(atom, opt, hl, fields) {
    const re = this.phraseRe(atom.v, opt), out = new Map();
    hl.phrases.push(re);
    const first = [...new Set([atom.v[0], ...(opt.prefix ? PREFIXES.map(p => p + atom.v[0]) : [])])].filter(t => this.has(t));
    const rest = atom.v.slice(1);
    if (rest.some(t => !this.has(t)) || !first.length) { hl.missing.push(atom.v.join(" ")); return out; }
    let cand = null;
    for (const t of rest) { const s = new Set(this.post(t).d); cand = cand ? new Set([...cand].filter(d => s.has(d))) : s; }
    const fs = new Set(first.flatMap(t => [...this.post(t).d]));
    cand = new Set([...cand].filter(d => fs.has(d)));
    const count = new Map();
    if (fields.includes(2) && this.positions) {
      const starts = new Map();
      for (const t of first) for (const [d, a] of this.posOf(t, cand)) starts.set(d, starts.has(d) ? [...starts.get(d), ...a] : [...a]);
      const nexts = rest.map(t => { const m = this.posOf(t, cand); return d => new Set(m.get(d) || []); });
      for (const [d, a] of starts) {
        const sets = nexts.map(f => f(d));
        let n = 0; for (const p of a) if (sets.every((s, i) => s.has(p + i + 1))) n++;
        if (n) count.set(d, n);
      }
    }
    for (const d of cand) {                                             // the title and summary are in memory: check them directly
      const doc = this.D[d], txt = normalize(fields.length === 1 ? doc.title : doc.title + "\n" + (doc.summary || "") + "\n" + (doc.who || ""));
      const n = (txt.match(re) || []).length;
      if (n && !count.has(d)) count.set(d, n);
    }
    for (const [d, n] of count) { out.set(d, (2 + Math.log(1 + n)) * (fields.length === 1 ? 2 : 1)); hl.occ?.set(d, (hl.occ.get(d) || 0) + n); }
    return out;
  }

  /** the forms that only the swapped endings brought */
  farForms(atom, toks, opt) {
    if (atom.eq || opt.exactForm || opt.suffix === false || atom.v.endsWith("*") || !numberForms(atom.v).length) return new Set();
    const near = this.expand(atom.v, {...opt, swap: false});
    return new Set([...toks].filter(t => !near.has(t)));
  }

  evalAtom(atom, opt, hl) {
    const fields = this.fieldsFor(atom, opt.field);
    if (atom.type === "phrase") return this.evalPhrase(atom, opt, hl, fields);
    const toks = this.expand(atom.v, atom.eq ? {...opt, exactForm: true} : opt);
    toks.forEach(t => hl.tokens.add(t));
    if (hl.forms && !hl.forms.some(f => f.term === atom.v)) {
      const forms = [...toks].map(t => [t, this.df(t)]).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
      hl.forms.push({term: atom.v, eq: !!atom.eq, forms});
    }
    if (!toks.size) hl.missing.push(atom.v);
    const far = this.farForms(atom, toks, opt), sc = this.scoreTokens(toks, fields, hl, far);
    const row = hl.forms?.find(f => f.term === atom.v); if (row) row.far = far;
    const syn = atom.eq || atom.v.endsWith("*") ? new Set() : this.close(atom.v, opt, toks);                 // close words count for less, and apart: a common one must not cheapen a rare one
    if (syn.size) { for (const [d, s] of this.scoreTokens(syn, fields, hl)) sc.set(d, (sc.get(d) || 0) + s * SYN); syn.forEach(t => hl.tokens.add(t)); if (row) row.syn = SAYS.get(fold(atom.v)) || SAYS.get(fold(this.stem(atom.v) || "")) || this.typo(atom.v, toks); }
    // safety net for rare words only: a common word already has plenty of whole-word matches
    if (opt.substring && !atom.eq && fields.includes(2) && !atom.v.endsWith("*") && atom.v.length >= 3 && sc.size < 15) {
      let added = 0;
      for (const [d, n] of this.substring(atom.v)) if (!sc.has(d)) { sc.set(d, .05 + .01 * Math.min(n, 10)); added++; }
      if (added) { hl.subs.push(atom.v); hl.subDocs = (hl.subDocs || 0) + added; }
    }
    return sc;
  }

  /** returns {scores: Map(docIndex -> score), hl, empty} */
  run(q, opt) {
    this.guesses = 0;
    const hl = {tokens: new Set(), phrases: [], missing: [], subs: [], forms: [], occ: new Map()};
    const {groups, neg} = this.parse(q);
    let scores = null;
    if (!groups.length) scores = new Map(this.D.map((_, d) => [d, 0]));
    else for (const g of groups) {
      const gs = new Map();
      for (const atom of g) for (const [d, s] of this.evalAtom(atom, opt, hl)) gs.set(d, (gs.get(d) || 0) + s);
      if (scores === null) scores = gs;
      else { const nx = new Map(); for (const [d, s] of scores) if (gs.has(d)) nx.set(d, s + gs.get(d)); scores = nx; }
    }
    for (const atom of neg) for (const d of this.evalAtom(atom, opt, {tokens: new Set(), phrases: [], missing: [], subs: []}).keys()) scores.delete(d);
    return {scores, hl, empty: !groups.length, terms: groups.flat().filter(a => a.type === "term").map(a => a.v)};
  }

  /** "any word" scoring for natural-language questions: OR over content words */
  runLoose(q, opt) {
    this.guesses = 0;
    const hl = {tokens: new Set(), phrases: [], missing: [], subs: [], forms: [], occ: new Map()};
    const words = tokenize(q).filter(w => !STOP.has(w) && w.length > 1);
    const scores = new Map();
    for (const w of words) for (const [d, s] of this.evalAtom({type: "term", v: w, field: null}, opt, hl)) scores.set(d, (scores.get(d) || 0) + s);
    const nq = normalize(q), typed = new Set(words.flatMap(w => [w, this.stem(w)]));
    hl.related = opt.syn ? [...new Set(TURNS.filter(([when]) => when.test(nq)).flatMap(([, add]) => add.split(" ")))].filter(w => !typed.has(w)) : [];
    for (const w of hl.related) for (const [d, s] of this.evalAtom({type: "term", v: w, field: null}, {...opt, syn: false, derive: false}, {tokens: hl.tokens, phrases: [], missing: [], subs: []})) scores.set(d, (scores.get(d) || 0) + s * TURN);
    return {scores, hl, empty: !words.length};
  }
}

export function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export function hlRegex(hl) {
  if (!hl) return null;
  // words are indexed without quotes; in the text they may carry one (תמא ↔ תמ"א)
  const word = t => /^[א-ת]{2,}$/.test(t) ? reEsc(t.slice(0, -1)) + `["'״׳]?` + t.slice(-1) : reEsc(t);
  const parts = [...hl.tokens].sort((a, b) => b.length - a.length).slice(0, 500).map(word);
  hl.phrases.forEach(re => parts.unshift(re.source.replace(/^\(\?<!.*?\)/, "").replace(/\(\?!.*?\)$/, "")));
  const subs = (hl.subs || []).map(reEsc);
  if (!parts.length && !subs.length) return null;
  const whole = parts.length ? `(?<!${LETTER})(?:${parts.join("|")})(?!${LETTER})` : "";
  return new RegExp(`(${[whole, ...subs].filter(Boolean).join("|")})`, "giu");
}
