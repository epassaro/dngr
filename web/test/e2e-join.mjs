// Browser end-to-end test of joining: observers, joining a started game,
// coming back after closing the tab, and surrendering.
//
//   npm run dev                      (in another terminal)
//   node test/e2e-join.mjs [url]
//
// Uses the public signaling relays (needs internet). CHROME=/path/to/chrome
// if it is not at /usr/bin/google-chrome.

import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const SHOTS = process.env.SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'],
});
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

async function open(label) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1300, height: 820 });
  page.on('pageerror', (e) => console.log(`[${label} pageerror] ${e.message}`));
  return { ctx, page };
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
const players = (page) => page.$$eval('#players .pname', (els) => els.map((e) => e.textContent));

async function join(page, link, name, { observer = false } = {}) {
  await page.goto(link, { waitUntil: 'networkidle0' });
  await page.type('#name', name);
  if (observer) await page.click('#observer');
  await page.click('#join');
}

// Host with one remote player and a robot, then start.
const host = await open('host');
await host.page.goto(BASE, { waitUntil: 'networkidle0' });
// robots at full speed: the test does not need to watch them
await host.page.evaluate(() => localStorage.setItem('teg-robot-speed', '0'));
await host.page.type('#name', 'Anfitrion');
await host.page.click('#create');
await host.page.waitForSelector('#colors .swatch:not([disabled])', { timeout: 20000 });
await host.page.click('#colors .swatch:not([disabled])');
const link = await host.page.evaluate(() => location.href);

const ana = await open('ana');
await join(ana.page, link, 'Ana');
await ana.page.waitForSelector('#colors .swatch:not([disabled])', { timeout: 45000 });
await ana.page.click('#colors .swatch:not([disabled])');
await host.page.click('#add-robot');
await sleep(1500);
await host.page.click('#start');
await sleep(2500);
check('game started for the remote player', /ronda/i.test(await text(ana.page, '#phase')), await text(ana.page, '#phase'));

// 1. Observer from the start.
const obs = await open('observer');
await join(obs.page, link, 'Mirona', { observer: true });
await obs.page.waitForFunction(() => /Observando/.test(document.querySelector('#phase')?.textContent), { timeout: 45000 })
  .catch(() => {});
await sleep(2000);
const obsPhase = await text(obs.page, '#phase');
const obsArmies = await obs.page.$$eval('.army', (els) => els.filter((e) => e.textContent).length);
check('observer sees the game', /Observando/.test(obsPhase) && obsArmies > 40, `${obsPhase}; ${obsArmies} armies drawn`);
check('observer has no actions', await obs.page.$eval('#actions', (e) => e.hidden));

// 2. Late player: should be offered to watch.
const late = await open('late');
await join(late.page, link, 'Tardio');
const offered = await late.page.waitForSelector('#started-dialog[open]', { timeout: 30000 }).then(() => true, () => false);
check('late player is offered observer mode', offered);
if (offered) {
  await late.page.click('#started-dialog button[value=observe]');
  await sleep(5000);
  check('late player watches after accepting', /Observando/.test(await text(late.page, '#phase')), await text(late.page, '#phase'));
}

// 3. Ana closes the tab and comes back with the same name.
await ana.page.close({ runBeforeUnload: true }); // like closing the tab
await ana.ctx.close();
await sleep(3000);
const hostSeesAna = (await players(host.page)).join(', ');
const back = await open('ana-again');
await join(back.page, link, 'Ana');
await sleep(8000);
const backPhase = await text(back.page, '#phase');
const backPlayers = await players(back.page);
check('player who left can come back', backPlayers.some((p) => p.startsWith('Ana') && p.includes('(vos)')) && /ronda/i.test(backPhase),
  `host saw: ${hostSeesAna}; back: ${backPhase}; ${backPlayers.join(', ')}`);
if (SHOTS) await back.page.screenshot({ path: `${SHOTS}/rejoin.png` });
if (process.env.VERBOSE) {
  console.log('  back log:', (await back.page.$$eval('#log li', (els) => els.map((e) => e.textContent))).join(' | '));
  console.log('  host log:', (await host.page.$$eval('#log li', (els) => els.map((e) => e.textContent))).slice(-5).join(' | '));
}

// 4. The host surrenders.
const surrenderVisible = await host.page.$eval('#surrender', (e) => !e.hidden);
check('surrender button visible during the game', surrenderVisible);
if (surrenderVisible) {
  // the secret mission is told in a dialog at the start: close it first
  if (await host.page.$('#mission-dialog[open]')) await host.page.click('#mission-dialog button');
  await host.page.click('#surrender');
  await host.page.waitForSelector('#ask-dialog[open]', { timeout: 5000 });
  await host.page.click('#ask-yes');
  await sleep(2500);
  const log = await host.page.$$eval('#log li', (els) => els.map((e) => e.textContent).slice(-6));
  check('surrender takes effect', log.some((t) => /rindi/i.test(t)), log.join(' | '));
  if (SHOTS) await host.page.screenshot({ path: `${SHOTS}/surrender.png` });
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
