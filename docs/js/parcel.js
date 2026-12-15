/* Reads a block and parcel the way people write them: "גוש 6638 חלקה 12", "ג' 6638 ח' 12", "6638/12", "חלקה 12 בגוש 6638".
   Adapted from topo-il, "מפה לעם" (static/js/parcelsearch.js, https://github.com/zomer-g/topo-il, MIT licence,
   see vendor/maplibre/topo-il-LICENSE.txt). */
const L = "א-ת";
const w = (re, tok) => [new RegExp(`(^|[^${L}a-z])(?:[ובלמ]{1,2})?(?:${re})(?![${L}a-z])`, "g"), `$1 ${tok} `];
const WORDS = [
  w('גו"ח|גוש[ /-]*(?:ו|/)?[ ]*חלקה|ג/ח|ג"ח|gush[ /-]*helka|block[ /-]*parcel', "GH"),
  w('תת[- ]?חלקה|ת"ח', "S"), w("תת[- ]?גוש", "T"),
  w("גוש|גושים|ג'|ג[.]|gush|block", "G"), w("חלקה|חלקות|ח'|ח[.]|helka|parcel|plot", "H"),
  [new RegExp(`(^|[^${L}])[ובלמ]?ג(?=\\s*[-:.]?\\s*\\d)`, "g"), "$1 G "], [new RegExp(`(^|[^${L}])[ובלמ]?ח(?=\\s*[-:.]?\\s*\\d)`, "g"), "$1 H "],
  w("מס'|מס[.]|מספר|מס|no[.]?|nr[.]?|num", ""),
];
/** → {g, h, bare} (h null for a whole block; bare: numbers alone, only a guess) or null */
export function parseParcel(q) {
  let s = String(q || "").toLowerCase().replace(/[״“”]/g, '"').replace(/[׳`’‘]/g, "'").replace(/[־–—]/g, "-").trim();
  if (!s || s.length > 60 || /\d\.\d+\s*,\s*\d/.test(s)) return null;
  for (const [re, tok] of WORDS) s = s.replace(re, tok);
  if (/[א-תa-z]/.test(s)) return null;                                  // other words: not a parcel
  const toks = s.split(/[^0-9A-Z]+/).filter(Boolean), isNum = t => /^\d+$/.test(t), used = new Set(), got = {};
  if (!toks.length || toks.some(t => !/^(\d{1,6}|G|H|T|S|GH)$/.test(t))) return null;
  const back = isNum(toks[0]) && !isNum(toks[toks.length - 1]);
  toks.forEach((t, i) => {                                               // a word takes the number after it, else the one before
    if (isNum(t) || t === "GH") return;
    const a = i + 1 < toks.length && isNum(toks[i + 1]) && !used.has(i + 1) ? i + 1 : -1, b = i > 0 && isNum(toks[i - 1]) && !used.has(i - 1) ? i - 1 : -1;
    const j = back ? (b >= 0 ? b : a) : (a >= 0 ? a : b);
    if (j < 0) return;
    used.add(j); if (!(t in got)) got[t] = +toks[j];
  });
  const free = toks.map((t, i) => isNum(t) && !used.has(i) ? +t : null).filter(x => x !== null), words = toks.some(t => !isNum(t));
  const g = got.G ?? free.shift(); let h = got.H; if (h == null && free.length) h = free.shift();
  if (free.length > 1 || (free.length && (!words || toks.includes("S")))) return null;
  if (g == null || g < 1 || (h != null && (h < 1 || h > 99999)) || (!words && g < 1000)) return null;
  return {g, h: h ?? null, bare: !words};
}
