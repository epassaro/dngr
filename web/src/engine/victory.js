// How a game was won. The server only says who won and their mission, also
// when they conquered the world or were the last one left.

/**
 * 'world', 'last' (every rival left the game) or 'mission'.
 * \p s is the client's snapshot when the winner is announced; \p isOut says
 * if a player surrendered, was eliminated or left.
 */
export function victory(s, winner, isOut) {
  if (s.countries.every((c) => c.owner === winner)) return 'world';
  const rivals = s.players.filter((p) => p.numjug !== winner);
  if (rivals.length && rivals.every(isOut)) return 'last';
  return s.withSecretMission || s.withCommonMission ? 'mission' : 'world';
}
