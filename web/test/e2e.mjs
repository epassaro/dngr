// Browser end-to-end test: a scripted, aggressive human plays against robots
// through real clicks on the map, buttons and dialogs.
//
//   npm run dev                      (in another terminal)
//   node test/e2e.mjs [url] [seconds]
//   FOG=1 node test/e2e.mjs ...      (with fog of war)
//
// Needs Chrome/Chromium: set CHROME=/path/to/chrome if it is not at
// /usr/bin/google-chrome. Reports which actions happened and any error the
// game printed.

import puppeteer from 'puppeteer-core';

const URL = process.argv[2] ?? 'http://localhost:5173/';
const SECONDS = Number(process.argv[3] ?? 240);
const SHOTS = process.env.SHOTS; // folder for screenshots, optional
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 860 });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('WebSocket')) problems.push(`console: ${m.text()}`);
});

const done = {};
const count = (what) => { done[what] = (done[what] ?? 0) + 1; };

await page.goto(URL, { waitUntil: 'networkidle0' });
// robots at full speed: the test does not need to watch them
await page.evaluate(() => localStorage.setItem('teg-robot-speed', '0'));
await page.type('#name', 'Tester');
await page.click('#create');
await page.waitForSelector('#colors .swatch:not([disabled])', { timeout: 20000 });
await page.click('#colors .swatch:not([disabled])');
await sleep(300);
for (let i = 0; i < 3; i++) await page.click('#add-robot');
await sleep(1500);
if (process.env.FOG) await page.click('#opt-fog'); // FOG=1: play with fog of war
if (process.env.QUICK) await page.click('#opt-quick'); // QUICK=1: defender rolls at most 2 dice
await page.click('#start');

const visible = (sel) => page.$eval(sel, (e) => !e.hidden && !e.closest('[hidden]')).catch(() => false);
const snap = () => page.evaluate(() => window.__teg.client.snapshot());
const adjacency = await page.evaluate(() => window.__teg.client.adjacency());

/** A point inside the visible shape of a country, in page coordinates. */
const pointIn = (id) => page.evaluate((id) => {
  const { board } = window.__teg;
  const it = board.items[id];
  const rect = board.stage.getBoundingClientRect();
  const s = board.scale;
  const army = it.army.getBoundingClientRect();
  // Start at the army marker and spiral out until a solid pixel is found.
  const ax = Math.round((army.x + army.width / 2 - rect.left) / s - it.x);
  const ay = Math.round((army.y + army.height / 2 - rect.top) / s - it.y);
  for (let r = 0; r < Math.max(it.w, it.h); r += 2) {
    for (let dx = -r; dx <= r; dx += 2) {
      for (const dy of [-r, r]) {
        for (const [px, py] of [[ax + dx, ay + dy], [ax + dy, ay + dx]]) {
          if (px < 0 || py < 0 || px >= it.w || py >= it.h) continue;
          if (it.alpha[(py * it.w + px) * 4 + 3] > 200) {
            return { x: rect.left + (it.x + px) * s, y: rect.top + (it.y + py) * s };
          }
        }
      }
    }
  }
  return null;
}, id);

async function clickCountry(id, button = 'left') {
  const p = await pointIn(id);
  if (!p) throw new Error(`no point inside country ${id}`);
  await page.mouse.click(p.x, p.y, { button });
}

/** My country with most armies that borders an enemy, and its weakest enemy neighbour. */
function bestAttack(s) {
  let best = null;
  for (const c of s.countries) {
    if (c.owner !== s.numjug || c.armies < 2) continue;
    for (const n of adjacency[c.id]) {
      const e = s.countries[n];
      if (e.owner === s.numjug) continue;
      const score = c.armies - e.armies;
      if (!best || score > best.score) best = { src: c.id, dst: n, score };
    }
  }
  return best;
}

function frontline(s) {
  const mine = s.countries.filter((c) => c.owner === s.numjug);
  const front = mine.filter((c) => adjacency[c.id].some((n) => s.countries[n].owner !== s.numjug));
  return (front.length ? front : mine).sort((a, b) => b.armies - a.armies)[0];
}

function tradeable(kinds) {
  const [a, b, c] = kinds;
  const jokers = kinds.filter((k) => k === 16).length;
  if (jokers) return true;
  return (a === b && b === c) || (a !== b && b !== c && a !== c);
}

const t0 = Date.now();
let attacksThisTurn = 0;
let regroupedThisTurn = false;
let lastTurnKey = '';
let winner = null;

while (Date.now() - t0 < SECONDS * 1000) {
  if (await page.$eval('#winner-dialog', (d) => d.open)) {
    winner = await page.$eval('#winner-title', (e) => e.textContent);
    count('winner dialog');
    break;
  }
  if (await page.$eval('#mission-dialog', (d) => d.open)) {
    await page.click('#mission-dialog button');
    count('mission dialog');
    await sleep(150);
    continue;
  }
  // after a conquest the popup asks how many armies go, and waits for it
  const move = await page.$('.combat.moving:not(.leaving) .combat-move.ready .won');
  if (move || await page.$('.combat.moving:not(.leaving)')) {
    if (move) {
      await move.click();
      count('move after conquest (popup)');
    }
    await sleep(150);
    continue;
  }
  if (await page.$eval('#count-dialog', (d) => d.open)) {
    const text = await page.$eval('#count-text', (e) => e.textContent);
    count(text.startsWith('Conquistaste') ? 'move after conquest' : 'regroup dialog');
    await page.click('#count-dialog button[value=ok]');
    await sleep(150);
    continue;
  }

  const s = await snap();
  const turnKey = `${s.roundNumber}:${s.whosTurn}`;
  if (turnKey !== lastTurnKey) {
    lastTurnKey = turnKey;
    attacksThisTurn = 0;
    regroupedThisTurn = false;
  }

  // Exchange cards whenever possible during placement.
  const myCards = s.countries.filter((c) => c.card.owner === s.numjug);
  if (await visible('#send-armies') && myCards.length >= 3) {
    for (let i = 0; i < myCards.length; i++) {
      for (let j = i + 1; j < myCards.length; j++) {
        for (let k = j + 1; k < myCards.length; k++) {
          const trio = [myCards[i], myCards[j], myCards[k]];
          if (!tradeable(trio.map((c) => c.card.kind))) continue;
          for (const c of trio) await page.click(`#cards .tcard[data-country="${c.id}"]`);
          if (!(await page.$eval('#exchange', (b) => b.disabled))) {
            await page.click('#exchange');
            count('exchange clicked');
          }
          i = j = k = myCards.length;
        }
      }
    }
    await sleep(300);
  }

  // Place 2 armies with a card of a country I own now (double click).
  const ejer2 = myCards.find((c) => c.owner === s.numjug && !c.card.used);
  if (ejer2 && s.status === 18) {
    await page.click(`#cards .tcard[data-country="${ejer2.id}"]`, { count: 2 });
    count('card armies (double click)');
    await sleep(300);
  }

  if (await visible('#send-armies')) {
    // First the continent bonuses, inside each continent; the rest on the front line.
    let left = s.placing.wanted - s.placing.total;
    for (const cont of s.placing.continents) {
      const inCont = s.countries.filter((c) => c.owner === s.numjug && c.continent === cont.id);
      for (let i = cont.placed; i < cont.required && left > 0; i++, left--) await clickCountry(inCont[0].id);
      if (cont.required) count('continent bonus placed');
    }
    const target = frontline(s);
    for (let i = 0; i < left && target; i++) await clickCountry(target.id);
    if (left > 0) {
      // right click once to remove and re-add: exercises fichas_sub
      await clickCountry(target.id, 'right');
      await clickCountry(target.id);
    }
    if (await page.$eval('#send-armies', (b) => b.disabled)) {
      count('send disabled (incomplete)');
      if (done['send disabled (incomplete)'] === 3) {
        const now = await snap();
        console.log('STUCK', JSON.stringify({ status: now.status, placing: { ...now.placing, perCountry: undefined },
          hint: await page.$eval('#hint', (e) => e.textContent),
          mine: now.countries.filter((c) => c.owner === now.numjug).map((c) => [c.id, c.continent, c.armies]) }));
      }
    } else {
      await page.click('#send-armies');
      count('placement sent');
    }
  } else if (await visible('#end-turn')) {
    const plan = bestAttack(s);
    const canAttack = s.status === 15 || s.status === 14 || s.status === 16;
    if (canAttack && plan && plan.score >= 1 && attacksThisTurn < 15) {
      if (s.attack.src >= 0) await clickCountry(s.attack.src); // deselect: a second click on the source
      await clickCountry(plan.src);
      await clickCountry(plan.dst);
      // the attack is offered in a popup first
      const offer = await page.waitForSelector('.combat.preview button', { timeout: 2000 }).catch(() => null);
      if (offer) await offer.click();
      attacksThisTurn++;
      count('attack');
      await sleep(250);
      continue;
    }
    if (!regroupedThisTurn && await visible('#regroup')) {
      regroupedThisTurn = true;
      // From an interior country with armies to a neighbour of mine.
      const mine = s.countries.filter((c) => c.owner === s.numjug && c.armies > 1);
      const pair = mine.flatMap((c) => adjacency[c.id]
        .filter((n) => s.countries[n].owner === s.numjug).map((n) => [c.id, n]))[0];
      if (pair) {
        await page.click('#regroup');
        await clickCountry(pair[0]);
        await clickCountry(pair[1]);
        count('regroup started');
        await sleep(300);
        continue;
      }
    }
    if (await visible('#get-card')) {
      await page.click('#get-card');
      count('get card clicked');
      await sleep(300);
    }
    await page.click('#end-turn');
    count('end turn');
  }
  await sleep(200);
}

const s = await snap();
// engine messages (and its errors) are kept in the chat, hidden unless asked for
const log = await page.$$eval('#log li.engine', (els) => els.map((e) => e.textContent));
const errors = await page.$$eval('#log li.engine.error', (els) => els.map((e) => e.textContent));
const counts = {};
for (const t of log) {
  for (const [re, name] of [[/recibiste la tarjeta/i, 'card received'], [/canje/i, 'exchange done'],
    [/conquist/i, 'conquest message']]) {
    if (re.test(t)) counts[name] = (counts[name] ?? 0) + 1;
  }
}
if (SHOTS) await page.screenshot({ path: `${SHOTS}/e2e-end.png` });
console.log(JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), round: s.roundNumber, winner,
  actions: done, log: counts, players: s.players.map((p) => `${p.name}: ${p.countries} países`) }, null, 2));
console.log(`game errors (${errors.length}):`);
for (const e of [...new Set(errors)]) console.log('  ', e);
console.log(`page problems (${problems.length}):`);
for (const p of [...new Set(problems)]) console.log('  ', p);
await browser.close();
