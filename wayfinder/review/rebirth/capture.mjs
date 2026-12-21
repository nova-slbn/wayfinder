// node capture.mjs <direction letters> [view,view] [wide|phone|both]  → ../../../dist/rebirth/<d>-<view>-<size>.png
import { createRequire } from 'module'; import { fileURLToPath } from 'url'; import path from 'path'; import fs from 'fs';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const find = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const exe = process.env.CHROME || find(process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1243');
export const VIEWS = ['sketches','trial','workshop','world','library','journal','maps','marks','canvas','settings','browser'];
const [, , ds = 'abc', vs = VIEWS.join(','), size = 'both'] = process.argv;
const out = path.resolve(here, '../../../dist/rebirth'); fs.mkdirSync(out, { recursive: true });
const sizes = { wide: [1280, 850], phone: [384, 832] };
const b = await chromium.launch({ executablePath: exe });
for (const d of ds) for (const [tag, [w, h]] of Object.entries(sizes)) {
  if (size !== 'both' && size !== tag) continue;
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: tag === 'phone' ? 2 : 1 });
  p.on('pageerror', e => console.log('ERR', d, e.message));
  for (const v of vs.split(',')) {
    await p.goto('file://' + here + `/page.html?d=${d}&v=${v}`); await p.waitForFunction(() => document.title === 'ready'); await p.evaluate(() => document.fonts.ready);
    const clip = await p.evaluate(() => { const s = document.getElementById('screen'); return [s.scrollWidth > innerWidth + 1, s.scrollHeight > innerHeight + 1]; });
    await p.screenshot({ path: `${out}/${d}-${v}-${tag}.png` });
    console.log(`${d}-${v}-${tag}`, clip[0] ? 'OVERFLOW-X' : '', clip[1] ? 'overflow-y' : '');
  }
  await p.close();
}
await b.close();
