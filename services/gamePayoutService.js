import AdminSetting from '../models/AdminSetting.js';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Calculate gross payout, admin commission on profit, and net player wallet payout.
 */
export const calculatePayout = async (
  betAmount,
  multiplier,
  customCommissionPercent = null
) => {
  const b = Number(betAmount);
  const m = Number(multiplier);

  let commissionPercent;
  if (customCommissionPercent !== null && customCommissionPercent !== undefined) {
    commissionPercent = Math.max(0, Math.min(100, Number(customCommissionPercent)));
  } else {
    const setting = await AdminSetting.getCurrent();
    commissionPercent = Number(setting.winCommissionPercent ?? 10);
  }

  const grossPayout = round2(b * m);
  const profit = Math.max(0, round2(grossPayout - b));

  let commissionAmount = 0;
  let netProfit = profit;
  let playerPayout = grossPayout;

  if (profit > 0 && commissionPercent > 0) {
    commissionAmount = round2(profit * (commissionPercent / 100));
    netProfit = round2(profit - commissionAmount);
    playerPayout = round2(b + netProfit);
  }

  return {
    betAmount: b,
    multiplier: m,
    grossPayout,
    profit,
    commissionPercent,
    commissionAmount,
    netProfit,
    playerPayout,
  };
};
