// Scanned verdicts -> raw/ocr/<id>.txt, with Tesseract (tesseract.js, Hebrew). Pages are joined with a form feed.
import {createRequire} from "node:module"; import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), C = path.join(ROOT, ".cache/ocr");
const {createWorker, createScheduler} = createRequire(C + "/")("tesseract.js");
const files = fs.readdirSync(C + "/png").sort(), out = {}, sch = createScheduler();
for (let i = 0; i < 4; i++) sch.addWorker(await createWorker("heb", 1, {langPath: C + "/node_modules/@tesseract.js-data/heb/4.0.0_best_int", cacheMethod: "none", gzip: true}));
await Promise.all(files.map(async f => { const {data} = await sch.addJob("recognize", `${C}/png/${f}`); const [id, p] = f.replace(".png", "").split("__"); (out[id] ??= [])[+p] = {t: data.text, c: data.confidence}; }));
await sch.terminate();
fs.mkdirSync(ROOT + "/raw/ocr", {recursive: true});
for (const [id, P] of Object.entries(out)) { fs.writeFileSync(`${ROOT}/raw/ocr/${id}.txt`, P.map(x => x.t).join("\f")); console.log(id, P.length, "pages, confidence", Math.round(P.reduce((s, x) => s + x.c, 0) / P.length)); }
