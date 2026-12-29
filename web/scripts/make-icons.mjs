// Draws the icons of the game (web/public/icons/*.png) with Chrome from one
// drawing. Only needed when the drawing changes:
//
//   node scripts/make-icons.mjs [folder]      (CHROME=/path/to/chrome)
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });

// Three dice that are generals. Each is drawn around its own centre: the die
// goes from -100 to 100 and the hat sits on its top edge (y = -100).
const INK = '#1d1a18';
const GOLD = '#e9b440';
const die = (fill, shade, pip, pips) => `
  <rect x="-100" y="-100" width="200" height="200" rx="38" fill="${shade}"/>
  <rect x="-100" y="-100" width="200" height="186" rx="38" fill="${fill}"/>
  <rect x="-100" y="-100" width="200" height="200" rx="38" fill="none" stroke="${INK}" stroke-width="10"/>
  ${pips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="19" fill="${pip}"/>`).join('')}`;

// Bismarck: the Prussian helmet, with its spike and the plate on the front
const pickelhaube = `
  <path d="M-9 -214L0 -272L9 -214Z" fill="${GOLD}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M-26 -202Q0 -226 26 -202V-190H-26Z" fill="${GOLD}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M-88 -84C-92 -160 -54 -198 0 -198S92 -160 88 -84Z" fill="#37322f" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
  <path d="M-62 -122C-58 -152 -44 -170 -24 -178" fill="none" stroke="#7b726c" stroke-width="9" stroke-linecap="round"/>
  <path d="M-108 -70Q0 -108 108 -70Q100 -92 84 -96Q0 -116 -84 -96Q-100 -92 -108 -70Z" fill="${GOLD}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M0 -170L13 -150L42 -156L30 -128L20 -112H-20L-30 -128L-42 -156L-13 -150Z" fill="${GOLD}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
const moustache = `<path d="M0 34C-14 20 -40 22 -54 42C-62 52 -74 50 -80 42C-78 66 -50 76 -28 66C-14 60 -6 54 0 48C6 54 14 60 28 66C50 76 78 66 80 42C74 50 62 52 54 42C40 22 14 20 0 34Z" fill="#fff" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;

// Napoleon: the two-cornered hat worn sideways, with the cockade
const bicorne = `
  <path d="M-150 -84C-136 -116 -112 -128 -92 -142C-62 -196 62 -196 92 -142C112 -128 136 -116 150 -84C110 -74 60 -92 0 -92S-110 -74 -150 -84Z" fill="#37322f" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
  <path d="M-136 -92C-118 -112 -96 -120 -76 -134C-46 -174 46 -174 76 -134C96 -120 118 -112 136 -92" fill="none" stroke="${GOLD}" stroke-width="8" stroke-linecap="round"/>
  <path d="M44 -148L34 -102" stroke="${GOLD}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="44" cy="-146" r="25" fill="#d8323c" stroke="${INK}" stroke-width="6"/><circle cx="44" cy="-146" r="15.5" fill="#fff"/><circle cx="44" cy="-146" r="8" fill="#2c57c4"/>`;

// Peron: the peaked cap of the Argentine army, combed hair and the wide smile
const cap = `
  <path d="M-97 -40V-92H-72V-58Q-76 -44 -97 -40ZM97 -40V-92H72V-58Q76 -44 97 -40Z" fill="${INK}"/>
  <path d="M-92 -118C-150 -140 -138 -186 -84 -196Q0 -222 84 -196C138 -186 150 -140 92 -118Z" fill="#8a7a4d" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
  <path d="M-108 -166C-96 -180 -70 -186 -46 -190" fill="none" stroke="#b3a26f" stroke-width="9" stroke-linecap="round"/>
  <path d="M-94 -126Q0 -146 94 -126V-88Q0 -106 -94 -88Z" fill="#b3282d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M-98 -92Q0 -112 98 -92C92 -64 50 -54 0 -54S-92 -64 -98 -92Z" fill="#26211f" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M-92 -97Q0 -117 92 -97" fill="none" stroke="${GOLD}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="0" cy="-158" r="27" fill="#6db7e8" stroke="${INK}" stroke-width="6"/><circle cx="0" cy="-158" r="17" fill="#fff"/><circle cx="0" cy="-158" r="9" fill="${GOLD}"/>`;
const line = (d, w = 9) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const teeth = (d) => `<path d="${d}" fill="#fff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
// eyes closed by the smile, cheeks, upper teeth
const smile = line('M-64 4Q-44 -22 -24 4', 11) + line('M24 4Q44 -22 64 4', 11) + line('M-68 -30Q-46 -44 -24 -34', 9) + line('M24 -34Q46 -44 68 -30', 9)
    + teeth('M-54 30Q0 42 54 30Q46 70 0 72Q-46 70 -54 30Z') + line('M-68 22Q-64 32 -54 32', 7) + line('M68 22Q64 32 54 32', 7);
const peron = `${die('#a9d8f2', '#74acd0', INK, [])}${smile}${cap}`;
const bismarck = `${die('#fbf3e2', '#d9c9a8', INK, [[-46, -22], [46, -22]])}${moustache}${pickelhaube}`;
const napoleon = `${die('#c8432f', '#96301f', '#fff', [[-46, -36], [46, -36], [0, 12], [-46, 58], [46, 58]])}${bicorne}`;
const generals = `
  <g transform="translate(92 352) rotate(-13) scale(.8)">${peron}</g>
  <g transform="translate(432 352) rotate(13) scale(.8)">${napoleon}</g>
  <g transform="translate(262 358) scale(.94)">${bismarck}</g>`;

// The name, a die for each letter in the colours of the generals (font: Noto Sans)
const letter = (x, angle, fill, shade, color, ch) => `<g transform="translate(${x} 536) rotate(${angle}) scale(.68)">
  ${die(fill, shade, INK, [])}<text y="55" text-anchor="middle" font-family="Noto Sans" font-weight="900" font-size="152" fill="${color}">${ch}</text></g>`;
const name = letter(38, -5, '#a9d8f2', '#74acd0', INK, 'D') + letter(187, 3, '#fbf3e2', '#d9c9a8', INK, 'N')
  + letter(337, -3, GOLD, '#b9852a', INK, 'G') + letter(486, 5, '#c8432f', '#96301f', '#fff', 'R');

const svg = (size, { rounded, scale, one, named }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
  ${rounded === null ? '' : `<rect width="512" height="512" rx="${rounded ? 96 : 0}" fill="#3b6f86"/>`}
  <g transform="translate(256 256) scale(${scale}) translate(-262 ${named ? -356 : -279})">${named ? name : ''}${one ? `<g transform="translate(262 391) scale(1.3)">${bismarck}</g>` : generals}</g></svg>`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage();
for (const [name, size, opts] of [
  ['icon-192', 192, { rounded: true, scale: 0.82, one: true }],
  ['icon-512', 512, { rounded: true, scale: 0.82, one: true }],
  // the system crops these: full background, the drawing inside the safe circle
  ['maskable-512', 512, { rounded: false, scale: 0.72, one: true }],
  ['apple-touch-icon', 180, { rounded: false, scale: 0.82, one: true }],
  // without background: the tab of the browser (tiny: one general) and the home screen
  ['favicon', 64, { rounded: null, scale: 1, one: true }],
  // (with the name, and without the empty bands above and below)
  ['logo', 512, { rounded: null, scale: 0.82, named: true, clip: { x: 0, y: 32, width: 512, height: 448 } }],
]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}html{background:transparent}svg{display:block}</style>${svg(size, opts)}`);
  await page.screenshot({ path: join(out, `${name}.png`), omitBackground: true, clip: opts.clip });
}
await browser.close();
