// End-to-end smoke test of the WebAssembly build, without a browser:
// host (server + robots) and one scripted human client in this process.
//
//   node web/test/smoke.mjs [rounds]

import createTegServer from '../public/wasm/teg-server.js';
import createTegRobot from '../public/wasm/teg-robot.js';
import createTegClient from '../public/wasm/teg-client.js';
import { TegHost } from '../src/engine/host.js';
import { TegClient, STATUS } from '../src/engine/client.js';

const ROUNDS = Number(process.argv[2] ?? 4);
const ROBOTS = 3;
const verbose = !!process.env.VERBOSE;
const log = verbose ? (...a) => console.log(...a) : () => {};

const host = await TegHost.create({ createTegServer, createTegRobot }, { seed: 1234, robotTickMs: 20, log, lang: 'es' });
const client = await TegClient.create(createTegClient, { log, lang: 'es' });

// In-page pipe between the client and the host.
const link = host.connect({
  send: (text) => client.receive(text),
  close: () => client.hangup(),
});
client.connect({ send: (text) => link.receive(text) }, 'tester');

const events = new Map();
let robotsRequested = false;
let started = false;
let lastStatus = -1;

const fail = (msg) => {
  console.error('FAIL:', msg);
  process.exit(1);
};
const timeout = setTimeout(() => fail(`timeout; events: ${JSON.stringify(Object.fromEntries(events))}`), 8_000);

function act() {
  const s = client.snapshot();
  if (s.roundNumber > ROUNDS) return finish(s);

  if (!robotsRequested && s.status === STATUS.ENABLED) {
    robotsRequested = true;
    for (let i = 0; i < ROBOTS; i++) client.addRobot();
    return;
  }
  if (!started && s.status === STATUS.ENABLED && s.players.length === ROBOTS + 1) {
    started = true;
    client.setGameOptions({ secretMission: true });
    client.start();
    return;
  }

  if (s.status !== lastStatus) {
    log('status', s.status, 'round', s.roundNumber, 'turn', s.whosTurn);
    lastStatus = s.status;
  }

  switch (s.status) {
    case STATUS.PLACE1:
    case STATUS.PLACE2:
    case STATUS.PLACE_CONTINENTS: {
      const mine = s.countries.filter((c) => c.owner === s.numjug);
      if (mine.length === 0) return;
      // Spread the armies round robin, then send them.
      const want = s.placing.wanted - s.placing.total;
      for (let i = 0; i < want; i++) client.clickCountry(mine[i % mine.length].id, true);
      if (!client.sendArmies()) fail(`placement rejected: ${JSON.stringify(client.snapshot().placing)}`);
      break;
    }
    case STATUS.ATTACK:
    case STATUS.TURN_START:
      client.endTurn();
      break;
    case STATUS.MOVE: {
      // After a conquest the client must say how many armies to move.
      break;
    }
    default:
      break;
  }
}

function finish(s) {
  clearTimeout(timeout);
  const owners = new Map();
  for (const c of s.countries) owners.set(c.owner, (owners.get(c.owner) ?? 0) + 1);
  console.log('OK: reached round', s.roundNumber);
  console.log('players:', s.players.map((p) => `${p.name}(${p.numjug}) ${p.countries} countries, ${p.armies} armies`).join('; '));
  console.log('countries per owner:', JSON.stringify(Object.fromEntries(owners)));
  console.log('gui events:', JSON.stringify(Object.fromEntries(events)));
  host.stop();
  process.exit(0);
}

client.addEventListener('gui', (e) => {
  events.set(e.name, (events.get(e.name) ?? 0) + 1);
  if (e.name === 'text') log(`[text ${e.args.level}]`, e.args.text);
  if (e.name === 'disconnect') fail('disconnected');
  if (e.name === 'connected') {
    const color = e.args.freeColors.findIndex(Boolean);
    client.chooseColor(color);
  }
  if (e.name === 'winner') return finish(client.snapshot());
  setTimeout(act, 0);
});
