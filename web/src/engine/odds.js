// Exact odds of an attack, for the combat popup (an option of the room).
//
// The rules of the dice (server/play.cpp): the attacker rolls one die per
// army above one, up to 3; the defender one per army, up to 3 (2 in quick
// mode). The highest dice are compared in pairs and ties go to the defender.

/** For a dice against d dice: the chance of each number of defender losses. */
const rollCache = new Map();
function roll(a, d) {
  const key = `${a}:${d}`;
  if (rollCache.has(key)) return rollCache.get(key);
  const pairs = Math.min(a, d);
  const counts = new Array(pairs + 1).fill(0);
  const total = 6 ** (a + d);
  const dice = new Array(a + d).fill(1);
  for (let n = 0; n < total; n++) {
    const att = dice.slice(0, a).sort((x, y) => y - x);
    const def = dice.slice(a).sort((x, y) => y - x);
    let defLost = 0;
    for (let i = 0; i < pairs; i++) if (att[i] > def[i]) defLost++;
    counts[defLost]++;
    // next combination of faces
    for (let i = 0; i < dice.length; i++) {
      if (dice[i] < 6) { dice[i]++; break; }
      dice[i] = 1;
    }
  }
  const odds = counts.map((c) => c / total);
  rollCache.set(key, odds);
  return odds;
}

/**
 * The chance that \p attackers armies conquer a country held by \p defenders
 * armies, attacking again and again until one side can no longer go on.
 */
export function conquestChance(attackers, defenders, maxDefenderDice = 3) {
  const memo = new Map();
  const chance = (a, d) => {
    if (d <= 0) return 1;
    if (a <= 1) return 0;
    const key = a * 4096 + d;
    if (memo.has(key)) return memo.get(key);
    const ad = Math.min(3, a - 1);
    const dd = Math.min(maxDefenderDice, d);
    const pairs = Math.min(ad, dd);
    const p = roll(ad, dd).reduce((sum, q, defLost) => sum + q * chance(a - (pairs - defLost), d - defLost), 0);
    memo.set(key, p);
    return p;
  };
  // deep fights are walked from small to big, so the recursion stays shallow
  for (let a = 2; a < attackers; a++) for (let d = 1; d < defenders; d++) chance(a, d);
  return chance(attackers, defenders);
}

/** A chance between 0 and 1 with two decimals, never 0 or 1 when it is not sure. */
export function chance(p) {
  if (p >= 1) return '1';
  if (p <= 0) return '0';
  if (p > 0.995) return '>0.99';
  if (p < 0.005) return '<0.01';
  return p.toFixed(2);
}
