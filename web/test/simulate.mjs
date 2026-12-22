// One whole game among robots, in Node, to compare rules: prints how many
// rounds and combats it took, as one line of JSON.
//
//   node web/test/simulate.mjs <seed> <quick 0|1>
//   WORLD=1      conquer the world (no secret or common mission)
//   LIMIT=600    seconds before giving up; PROGRESS=1 prints the state every 5 s
//
// Four robots and a passive player who only places armies (the game needs a
// client to start it).
import createTegServer from '../public/wasm/teg-server.js';
import createTegRobot from '../public/wasm/teg-robot.js';
import createTegClient from '../public/wasm/teg-client.js';
import { TegHost } from '../src/engine/host.js';
import { TegClient, STATUS } from '../src/engine/client.js';
const SEED = Number(process.argv[2] ?? 1); const QUICK = process.argv[3] === '1';
const ROBOTS = 4; const log = () => {};
const host = await TegHost.create({ createTegServer, createTegRobot }, { seed: SEED, robotTickMs: 1, log, lang: 'es' });
const client = await TegClient.create(createTegClient, { log, lang: 'es' });
const link = host.connect({ send: (t) => client.receive(t), close: () => client.hangup() });
client.connect({ send: (t) => link.receive(t) }, 'tester');
let robotsRequested = false, started = false, dice = 0, maxDef = 0;
const t0 = Date.now();
const done = (why) => { const s = client.snapshot(); console.log(JSON.stringify({ seed: SEED, quick: QUICK, why, rounds: s.roundNumber, combats: dice, maxDef, quickSeen: s.quickMode, secs: Math.round((Date.now() - t0) / 1000) })); host.stop(); process.exit(0); };
setTimeout(() => done('timeout'), Number(process.env.LIMIT ?? 600) * 1000);
setInterval(() => { const s = client.snapshot(); if (process.env.PROGRESS) console.error('round', s.roundNumber, 'status', s.status, 'turn', s.whosTurn, 'combats', dice, 'mine', s.countries.filter((c) => c.owner === s.numjug).length); }, 5000);
function act() {
  const s = client.snapshot();
  if (!robotsRequested && s.status === STATUS.ENABLED) { robotsRequested = true; for (let i = 0; i < ROBOTS; i++) client.addRobot(); return; }
  if (!started && s.status === STATUS.ENABLED && s.players.length === ROBOTS + 1) {
    started = true; client.setGameOptions({ secretMission: !process.env.WORLD, commonMission: !process.env.WORLD, quickMode: QUICK }); client.start(); return;
  }
  switch (s.status) {
    case STATUS.PLACE1: case STATUS.PLACE2: case STATUS.PLACE_CONTINENTS: {
      const mine = s.countries.filter((c) => c.owner === s.numjug); if (!mine.length) return;
      const want = s.placing.wanted - s.placing.total;
      for (let i = 0; i < want; i++) client.clickCountry(mine[i % mine.length].id, true);
      client.sendArmies(); break;
    }
    case STATUS.ATTACK: case STATUS.TURN_START: client.endTurn(); break;
    default: break;
  }
}
client.addEventListener('gui', (e) => {
  if (e.name === 'dice') { dice++; const d = client.snapshot().dice; maxDef = Math.max(maxDef, d.dstDice.filter((n) => n > 0).length); }
  if (e.name === 'connected') client.chooseColor(e.args.freeColors.findIndex(Boolean));
  if (e.name === 'winner') return done('winner');
  if (e.name === 'disconnect') return done('disconnect');
  setTimeout(act, 0);
});
