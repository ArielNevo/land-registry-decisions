// The sharing image, docs/media/og.jpg (1200x630), drawn from og.html.  Run: cd video && node og.mjs
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--allow-file-access-from-files'], defaultViewport: { width: 1200, height: 630 } });
const p = await b.newPage();
await p.goto(pathToFileURL(path.join(here, 'og.html')).href, { waitUntil: 'networkidle0' });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: path.join(here, '..', 'docs', 'media', 'og.jpg'), type: 'jpeg', quality: 86 });
await b.close();
