// Draws the icons of the installable app (web/public/icons/*.png) with Chrome from
// one drawing. Only needed when the drawing changes:
//
//   node scripts/make-icons.mjs      (CHROME=/path/to/chrome)
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });

// An empanada: half a disc with its folded edge (the repulgue) along the arc.
const folds = [];
for (let i = 0; i <= 12; i++) {
  const t = Math.PI + (i * Math.PI) / 12;
  const x = 256 + 178 * Math.cos(t);
  const y = 338 + 190 * Math.sin(t);
  const deg = (t * 180) / Math.PI + 90;
  folds.push(`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(1)})">
    <ellipse rx="31" ry="25" fill="#d98a35" stroke="#8a4a17" stroke-width="7"/>
    <path d="M-12 12Q-4 -8 14 -12" fill="none" stroke="#f3bd6c" stroke-width="7" stroke-linecap="round"/></g>`);
}
const empanada = `
  <path d="M78 338A178 190 0 0 1 434 338Q434 372 398 372H114Q78 372 78 338Z" fill="#8a4a17"/>
  ${folds.join('')}
  <path d="M98 336A158 166 0 0 1 414 336Q414 362 388 362H124Q98 362 98 336Z" fill="url(#dough)" stroke="#8a4a17" stroke-width="7"/>
  <path d="M150 300A112 112 0 0 1 222 222" fill="none" stroke="#fbdc9d" stroke-width="13" stroke-linecap="round"/>
  <g fill="#b9651f" opacity=".7"><circle cx="318" cy="262" r="8"/><circle cx="348" cy="304" r="6"/><circle cx="276" cy="316" r="7"/><circle cx="208" cy="326" r="6"/><circle cx="268" cy="236" r="5"/></g>`;
const svg = (size, { rounded, scale }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
  <defs><linearGradient id="dough" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c677"/><stop offset="1" stop-color="#df943f"/></linearGradient></defs>
  <rect width="512" height="512" rx="${rounded ? 96 : 0}" fill="#2f5d73"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -258)">${empanada}</g></svg>`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage();
for (const [name, size, opts] of [
  ['icon-192', 192, { rounded: true, scale: 1.08 }],
  ['icon-512', 512, { rounded: true, scale: 1.08 }],
  // the system crops these: full background, the drawing inside the safe circle
  ['maskable-512', 512, { rounded: false, scale: 0.82 }],
  ['apple-touch-icon', 180, { rounded: false, scale: 1 }],
]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${svg(size, opts)}`);
  await page.screenshot({ path: join(out, `${name}.png`), omitBackground: true });
}
await browser.close();
