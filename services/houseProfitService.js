import AdminSetting from '../models/AdminSetting.js';

/**
 * Determine if house profit protection triggers for the current round.
 */
export const shouldHouseWin = async (setting = null) => {
  const activeSetting = setting || (await AdminSetting.getCurrent());

  if (!activeSetting.autoResultMode) {
    return false;
  }

  const rate = Number(activeSetting.houseProfitRate ?? 78);
  if (rate <= 0) return false;
  if (rate >= 100) return true;

  const roll = Math.floor(Math.random() * 10000) + 1;
  return roll <= Math.round(rate * 100);
};

/**
 * Universal House Profit Outcome Selector matching HouseProfitService::selectWinningOutcome:
 * 1. 0 betted options or !forceHouseWin -> random candidate
 * 2. 1 betted option -> picks a zero-payout unbetted candidate (solo bettor loses)
 * 3. >=2 betted options -> picks tied minimum-payout candidate
 */
export const selectWinningOutcome = (
  allCandidates,
  payoutByCandidate = {},
  betsByCandidate = {},
  forceHouseWin = true
) => {
  if (!allCandidates || allCandidates.length === 0) return 0;

  const positive = {};
  const zero = [];

  for (const cand of allCandidates) {
    const payout = Number(payoutByCandidate[cand] ?? 0);
    const betAmt = Number(betsByCandidate[cand] ?? 0);
    if (payout > 0 || betAmt > 0) {
      positive[cand] = payout;
    } else {
      zero.push(cand);
    }
  }

  const bettedKeys = Object.keys(positive);
  if (bettedKeys.length === 0 || !forceHouseWin) {
    return allCandidates[Math.floor(Math.random() * allCandidates.length)];
  }

  if (bettedKeys.length === 1) {
    if (zero.length > 0) {
      return zero[Math.floor(Math.random() * zero.length)];
    }
    return bettedKeys[0];
  }

  const entries = bettedKeys
    .map((k) => ({ cand: allCandidates.find((c) => String(c) === String(k)) ?? k, payout: positive[k] }))
    .sort((a, b) => a.payout - b.payout);

  const minPayout = entries[0].payout;
  const tied = entries.filter((e) => Math.abs(e.payout - minPayout) < 0.001).map((e) => e.cand);
  return tied[Math.floor(Math.random() * tied.length)];
};
