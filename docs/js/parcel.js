/* Reads a block and parcel as people type them: "גוש 6638 חלקה 12", "בגוש 6638, ח' 12", "חלקה 12 בגוש 6638",
   "גו"ח 6638/12", "block 6638 parcel 12", or the numbers alone, "6638/12". */
const PRE = "(?:^|[\\s,;:(])[ובל]{0,2}";                           // a word may carry ו, ב or ל in front: "ובחלקה"
const NO = "\\s*(?:מס(?:פר|['.])?\\s*)?[:.\\-]?\\s*";             // "מס'", "מספר", ":" between the word and the number
const BLOCK = `(?:גוש|ג['.]|ג(?=\\s*\\d)|gush|block)`, PARCEL = `(?:חלקה|ח['.]|ח(?=\\s*\\d)|helka|parcel|plot)`;
const SUB = new RegExp(`${PRE}(?:תת[- ]?חלקה|ת"ח)\\s*\\d{1,4}(?!\\d)`, "i");     // a sub-parcel is not looked up: the parcel is enough
const PAIR = new RegExp(`${PRE}(?:גו"ח|ג"ח|ג/ח|גוש\\s*(?:ו|/)\\s*חלקה)${NO}(\\d{1,6})\\s*[/\\\\-]\\s*(\\d{1,5})(?!\\d)`, "i");
const B = new RegExp(`${PRE}${BLOCK}${NO}(\\d{1,6})(?!\\d)`, "i"), P = new RegExp(`${PRE}${PARCEL}${NO}(\\d{1,5})(?!\\d)`, "i");

/** → {g, h, bare} (h null for a whole block; bare: numbers without words, only a guess) or null */
export function parseParcel(q) {
  let s = " " + String(q || "").replace(/[״“”]/g, '"').replace(/[׳`’‘]/g, "'").replace(/[־–—]/g, "-").trim().toLowerCase() + " ";
  if (s.length > 62) return null;
  let g = null, h = null, m;
  const cut = re => { m = re.exec(s); if (m) s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); return m; };
  cut(SUB);
  if (cut(PAIR)) { g = +m[1]; h = +m[2]; }
  else {
    if (cut(B)) g = +m[1];
    if (cut(P)) h = +m[1];
  }
  const words = g !== null || h !== null;
  s = s.replace(/[\s,;:.()]+/g, " ").trim();
  if (words) {
    if (g === null && h !== null && /^\d{3,6}$/.test(s)) { g = +s; s = ""; }        // "חלקה 12 6638": the other number is the block
    if (h === null && g !== null && /^\d{1,5}$/.test(s)) { h = +s; s = ""; }        // "גוש 6638 12": the other number is the parcel
    if (s) return null;                                                        // other words: not a parcel
  } else {
    m = /^(\d{3,6})(?:\s*[/\\\-\s]\s*(\d{1,5}))?$/.exec(s);
    if (!m) return null;
    g = +m[1]; h = m[2] ? +m[2] : null;
  }
  if (g === null || g < 1 || (h !== null && h < 1) || (!words && g < 1000)) return null;
  return {g, h, bare: !words};
}
