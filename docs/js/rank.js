/* The smart search: words and meaning in one ranking. No page code here, so tests/search_exam.mjs runs exactly what the site runs. */
import {tokenize} from "./engine.js?v=12";

// Two lists, one ranking. A place in the words list loses weight faster: what the words are sure of must not drown under documents that both lists
// half agree on. Chosen on the tuning half of tests/search_exam.json, from the middle of a flat area
const WORDS = 20, SENSE = 40;
export const LEX = 25, NEAR = 40;          // a search by meaning keeps the closest documents: so many by words, so many by meaning

/** all the candidates for a question, before any filter. sem: the loaded Semantic object, or null while the model is not in.
    strict: documents with every word; lex: documents by their words, best first; sem: every document by its closest passage */
export async function candidates(ENG, sem, q, opt) {
  // close words (lexicon.js) help to find; "has every word" is counted by the visitor's own words only
  const strict = ENG.run(q, {...opt, syn: false, substring: true}), loose = ENG.runLoose(q, {syn: true, ...opt}), hl = loose.hl;
  (strict.hl.subs || []).forEach(x => hl.subs.push(x));
  const lex = [...loose.scores.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  return {strict: strict.scores, lex, sem: sem ? sem.rank(await sem.one(q, "query: ")) : [], hl, shortQ: tokenize(q).length <= 2};      // one or two words: the visitor is looking for where they appear
}

/** The documents of the current filter, with their scores. The filter comes first and the closest documents are chosen inside it:
    choosing "appeals" brings the closest appeals, not the few that made the general list.
    fits: does a document pass the filters, or null without any. about(d): the question tells of a known situation and this document is about it */
export function fuse(raw, fits = null, about = null) {
  const all = !fits, lex = all ? raw.lex : raw.lex.filter(fits), sem = raw.sem.filter(x => all ? x.top : fits(x.d)), strict = all ? raw.strict : new Map([...raw.strict].filter(([d]) => fits(d)));
  const fused = new Map(), add = (d, s) => fused.set(d, (fused.get(d) || 0) + s);
  lex.forEach((d, r) => add(d, 1 / (WORDS + r)));
  for (const [d, sc] of strict) add(d, raw.shortQ ? (sc > .2 ? .06 : .03) : .01);
  sem.forEach((x, r) => add(x.d, 1 / (SENSE + r)));
  if (about) for (const d of fused.keys()) if (about(d)) add(d, .008);
  const keep = new Set([...strict.keys(), ...lex.slice(0, LEX), ...sem.slice(0, NEAR).map(x => x.d)]), used = sem.filter(x => keep.has(x.d) || all);
  return {scores: fused, list: [...fused.keys()].filter(d => keep.has(d)), exactHits: strict.size,
    near: new Map(used.map(x => [x.d, x.near])), sem: new Map(used.map(x => [x.d, x.s])), passages: new Map(used.map(x => [x.d, x.p]))};
}
/** best first; equal scores: the newer document */
export const order = (D, scores, list) => list.sort((a, b) => scores.get(b) - scores.get(a) || (D[b].date || "").localeCompare(D[a].date || "") || a - b);
