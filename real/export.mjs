// node real/export.mjs film.json out.mp4: exports a Tweenbox film without opening a window. Needs Google Chrome and playwright-core.
import { createServer } from 'node:http';import { readFileSync, writeFileSync } from 'node:fs';import { pathToFileURL } from 'node:url';
const [film, out] = process.argv.slice(2);
if (!out) { console.error('usage: node real/export.mjs film.json out.mp4'); process.exit(2); }
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(process.env.PLAYWRIGHT_CORE).href : 'playwright-core')); } catch { console.error('playwright-core is missing. Run npm install playwright-core, or set PLAYWRIGHT_CORE to its index.mjs.'); process.exit(1); }
const page = readFileSync(new URL('../tweenbox.html', import.meta.url)), project = JSON.parse(readFileSync(film));
let saved = false;
const server = createServer((q, r) => {
  if (q.method !== 'POST') { r.setHeader('content-type', 'text/html'); return r.end(page); }
  const b = []; q.on('data', c => b.push(c)).on('end', () => { writeFileSync(out, Buffer.concat(b)); saved = true; r.end(); });
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let error = '';
try {
  const p = await browser.newPage(); await p.goto(`http://127.0.0.1:${server.address().port}/`);
  error = await p.evaluate(async f => {
    tweenbox.load(f); tweenbox.play(false); await document.fonts.ready; await new Promise(r => setTimeout(r, 1000));
    if (tweenbox.doc.layers.length !== f.layers.length || tweenbox.doc.duration !== f.duration) return 'Tweenbox did not accept the film. Run: node tweenbox.mjs check';
    await tweenbox.exportMp4(); if (!window.lastExport) return document.body.innerText.slice(-300);
    await fetch('/save', { method: 'POST', body: window.lastExport }); return '';
  }, project);
} catch (e) { error = e.message; } finally { await browser.close(); server.close(); }
if (error || !saved) { console.error(error || 'nothing was exported'); process.exit(1); }
