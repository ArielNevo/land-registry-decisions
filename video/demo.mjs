// Builds demo.json for the search tutorial from the site's real results:  node demo.mjs <site url> <ruling id> "<query>" "<missing word>" "<quote>" "<found words>" "<question for the answer scene>"
// "words" = the word engine's order, "meaning" = the model's order, "merged" = the list the visitor sees.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [base, id, query, missing, quote, found, ask] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await b.newPage();
// the first quoted sentence the site shows for a question (the film uses a question whose quote names nobody)
const firstQuote = () => { const pick = document.querySelector('#turn .extract p'), id = pick.querySelector('.cite').dataset.open, t = pick.cloneNode(true); t.querySelector('.cite').remove(); return { text: t.textContent.trim().replace(/^"|"$/g, ''), id }; };
await p.setViewport({ width: 1280, height: 900 });
await p.goto(base, { waitUntil: 'networkidle2' });
await p.focus('#q'); await p.keyboard.type(query); await p.keyboard.press('Enter');
await p.waitForFunction(() => /ready/.test(document.querySelector('#model-state').className), { timeout: 120000 });
await new Promise(r => setTimeout(r, 6000));
const r = await p.evaluate(async q => {
  const docs = await (await fetch('data/decisions.json')).json();
  const E = await import('./js/engine.js'), S = await import('./js/semantic.js');
  const eng = new E.Engine(docs), sem = new S.Semantic();
  await eng.open(await (await fetch('data/index.bin')).arrayBuffer()); await sem.load();
  const opt = { prefix: true, suffix: true, derive: true };
  const words = [...eng.runLoose(q, opt).scores.entries()].sort((a, b) => b[1] - a[1]).map(x => docs[x[0]].id);
  const [qv] = await sem.embed([q], 'query: '), meaning = [...new Set(sem.search(qv).map(x => docs[sem.doc(x.p)].id))];
  const merged = [...document.querySelectorAll('#list .item h3 a')].map(a => a.dataset.open);
  return { words, meaning, merged, info: Object.fromEntries(docs.map(d => [d.id, [d.case || '', d.office || '', d.title || '']])) };
}, query);
await p.evaluate(() => document.querySelector('#q').select()); await p.focus('#q'); await p.keyboard.type(ask); await p.keyboard.press('Enter');
await new Promise(x => setTimeout(x, 8000));
r.answer = await p.evaluate(firstQuote);
await b.close();
const rank = k => r[k].indexOf(id) + 1;
console.log('rank of', id, { words: rank('words'), meaning: rank('meaning'), merged: rank('merged') });
const cite = x => { const [n, o, t] = r.info[x]; return n ? `תיק ${n}${o ? ` · לשכת ${o}` : ''}` : t; };
const short = x => r.info[x][0] || r.info[x][2];
for (const k of ['words', 'meaning', 'merged']) console.log(k, r[k].slice(0, 8).map(x => x + ' ' + short(x)).join(' | '));
const text = fs.readFileSync(new URL(`../docs/data/t/${id}.txt`, import.meta.url), 'utf8');
if (!text.includes(quote) || text.includes(missing)) throw new Error('the quote must be in the ruling and the word must be absent');
fs.writeFileSync(new URL('demo.json', import.meta.url), JSON.stringify({ query, missing, found, quote, cite: cite(id), words: r.words.slice(0, 6).map(short), meaning: r.meaning.slice(0, 6).map(short), merged: r.merged.slice(0, 7).map(short), answer: { ask, text: r.answer.text, cite: cite(r.answer.id) } }, null, 1));
console.log(r.answer);
