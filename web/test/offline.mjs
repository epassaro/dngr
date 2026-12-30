// The installed app without a connection: loads the build once, stops the
// server, cuts the network, opens it again and plays against robots. Then a
// new version comes, which must not interrupt the game.
//
//   npm run build && node test/offline.mjs
//
// Uses a copy of web/dist. CHROME=/path/to/chrome if it is not at
// /usr/bin/google-chrome.
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const SHOTS = process.env.SHOTS;
const dir = mkdtempSync(join(tmpdir(), 'teg-offline-'));
cpSync(fileURLToPath(new URL('../dist', import.meta.url)), dir, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.xml': 'text/xml', '.webmanifest': 'application/manifest+json' };
// under a folder, like GitHub Pages
const serve = () => new Promise((resolve) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/^\/dngr\//, '') || 'index.html';
    try {
      const body = readFileSync(join(dir, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  }).listen(PORT, () => resolve(server));
});
const PORT = 5191;
const BASE = `http://localhost:${PORT}/dngr/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

let server = await serve();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
let offline = false;
async function open() {
  const p = await browser.newPage();
  await p.setViewport({ width: 412, height: 860, isMobile: true, hasTouch: true });
  p.on('pageerror', (e) => { console.log(`[pageerror] ${e.message}`); failed++; });
  if (offline) await p.setOfflineMode(true);
  return p;
}
let page = await open();
const files = () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('teg-files-')));
const text = (sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => '');

await page.goto(BASE, { waitUntil: 'load' });
await page.evaluate(() => navigator.serviceWorker.ready);
const cdp = await page.createCDPSession();
const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
check('Chrome finds it installable', installabilityErrors.length === 0, installabilityErrors.map((e) => e.errorId).join(', '));
const first = await files();

server.closeAllConnections();
await new Promise((r) => { server.close(r); });
offline = true;
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'load' });
check('opens without a connection', /Dados y Generales/.test(await text('h1')));
// the browser's own signal, which the emulated cut does not give after a load
if (await page.evaluate(() => navigator.onLine)) {
  console.log('      (navigator.onLine still true: sending the offline event by hand)');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    dispatchEvent(new Event('offline'));
  });
}
check('says so on the home screen', await page.$eval('#home-offline', (e) => !e.hidden && e.checkVisibility()), await text('#home-offline'));
if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-home.png` });
await page.evaluate(() => localStorage.setItem('teg-robot-speed', '0'));
await page.type('#name', 'Tester');
await page.click('#create');
await page.waitForSelector('#colors .swatch:not([disabled])', { timeout: 15000 });
await page.click('#colors .swatch:not([disabled])');
await page.click('#add-robot');
await page.click('#add-robot');
await sleep(1000);
await page.click('#start');
await sleep(4000);
const armies = await page.$$eval('.army', (els) => els.filter((e) => e.textContent).length);
const icon = () => page.evaluate(async () => (await (await fetch('icons/icon-192.png')).blob()).size).catch(() => 0);
check('has the icon without a connection', await icon() > 0);
check('plays against robots', armies === 50 && /ronda/i.test(await text('#phase')), `${await text('#phase')}; ${armies} countries`);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-game.png` });

// Android closes the app in the middle of the game: offered when it is opened again
const board = (p) => p.evaluate(() => [...document.querySelectorAll('#players .pname')].map((e) => e.textContent).sort().join() + ' '
  + [...document.querySelectorAll('.army')].map((e) => e.style.backgroundColor).join());
const before = await board(page);
const other = await open();
await other.goto(BASE, { waitUntil: 'load' });
await sleep(800);
check('not offered while another tab plays it', await other.$eval('#resume', (e) => e.hidden));
await page.close();
page = other;
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('#resume', { visible: true, timeout: 5000 }).catch(() => {});
const note = await text('#resume-note');
check('offers the game after closing the app', /^Ronda 1 · .* · con /.test(note), note);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/resume.png` });
await page.click('#resume');
await sleep(4000);
const after = await board(page);
check('goes on with the same players and countries', before === after && /ronda/i.test(await text('#phase')), await text('#phase'));

// a new version, with another icon, while playing
writeFileSync(join(dir, 'icons/icon-192.png'), 'new icon');
writeFileSync(join(dir, 'sw.js'), readFileSync(join(dir, 'sw.js'), 'utf8').replace(/VERSION = '[^']*'/, "VERSION = 'new'"));
server = await serve();
await page.setOfflineMode(false);
await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
await sleep(2500);
check('a new version does not interrupt the game', /ronda/i.test(await text('#phase')) && (await files()).includes(first[0]));
check('the icon is the new one already', await icon() === 'new icon'.length);

await browser.close();
server.closeAllConnections();
server.close();
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
