const hashSeed = (input) => {
  const str = String(input || 's16b');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

/**
 * Deterministic simulated + real active player count per round (always 2,050 to 6,000).
 */
export const getRoundPlayersCount = (gameKey, roundSeed, realCount = 0) => {
  const h = hashSeed(`${String(gameKey || 'game')}:${String(roundSeed || 'live')}`);
  const base = 2050 + (h % 3850); // 2050..5899
  return Math.min(6000, Math.max(2050, base + Math.max(0, Number(realCount) || 0)));
};

/**
 * Realistic simulated total pool scaled smoothly with round player count.
 */
export const getRoundTotalPool = (gameKey, roundSeed, playerCount, realPool = 0) => {
  const h = hashSeed(`pool:${String(gameKey || 'game')}:${String(roundSeed || 'live')}`);
  const avgStake = 140 + (h % 210); // Rs.140..349 avg stake
  return Math.round(playerCount * avgStake + Math.max(0, Number(realPool) || 0));
};
