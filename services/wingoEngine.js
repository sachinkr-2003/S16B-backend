import AdminSetting from '../models/AdminSetting.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import WingoBet from '../models/WingoBet.js';
import WingoPeriod from '../models/WingoPeriod.js';
import { calculatePayout } from './gamePayoutService.js';
import { selectWinningOutcome, shouldHouseWin } from './houseProfitService.js';
import { getIstParts, istMidnightUtc, round2 } from '../utils/istTime.js';

export const GAME_TYPES = {
  '30s': 30,
  '1m': 60,
  '3m': 180,
  '5m': 300,
};

export const LOCK_SECONDS = 5;

export const getMatchingNumbers = (color = null, size = null) => {
  const nums = [];
  for (let i = 0; i <= 9; i += 1) {
    const attr = WingoPeriod.getAttributesForNumber(i);
    let ok = true;
    if (color) {
      if (color === 'green' && !['green', 'green_violet'].includes(attr.color)) ok = false;
      else if (color === 'red' && !['red', 'red_violet'].includes(attr.color)) ok = false;
      else if (color === 'violet' && !['red_violet', 'green_violet'].includes(attr.color)) ok = false;
    }
    if (size && attr.size !== size) ok = false;
    if (ok) nums.push(i);
  }
  return nums;
};

export const calculateExposure = async (periodId) => {
  const bets = await WingoBet.find({ periodId, status: 'pending' });
  const payoutMap = {};
  for (let num = 0; num <= 9; num += 1) {
    const attr = WingoPeriod.getAttributesForNumber(num);
    let totalPayout = 0;
    for (const bet of bets) {
      const mult = evaluateBetMultiplier(bet, num, attr);
      if (mult > 0) totalPayout += Number(bet.amount) * mult;
    }
    payoutMap[num] = round2(totalPayout);
  }
  return payoutMap;
};

export const evaluateBetMultiplier = (bet, winNum, attr) => {
  const sel = String(bet.betSelection).toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (bet.betType === 'number') {
    return Number(sel) === Number(winNum) ? 9.0 : 0;
  }
  if (bet.betType === 'color') {
    if (sel === 'green') {
      if (attr.color === 'green') return 2.0;
      if (attr.color === 'green_violet') return 1.5;
      return 0;
    }
    if (sel === 'red') {
      if (attr.color === 'red') return 2.0;
      if (attr.color === 'red_violet') return 1.5;
      return 0;
    }
    if (sel === 'violet') {
      return ['red_violet', 'green_violet'].includes(attr.color) ? 4.5 : 0;
    }
    return 0;
  }
  if (bet.betType === 'size') {
    return sel === attr.size ? 2.0 : 0;
  }
  if (bet.betType === 'combination') {
    const comboMap = {
      green_big: [7, 9],
      green_small: [1, 3],
      red_big: [6, 8],
      red_small: [2, 4],
      violet_big: [5],
      violet_small: [0],
    };
    if (!comboMap[sel] || !comboMap[sel].includes(Number(winNum))) return 0;
    return sel.startsWith('violet_') ? 9.0 : 4.5;
  }
  return 0;
};

export const settlePeriod = async (period) => {
  const claimed = await WingoPeriod.findOneAndUpdate(
    { _id: period._id, status: { $in: ['betting', 'locked'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return WingoPeriod.findById(period._id);

  let winNum;
  if (claimed.isManual) {
    if (claimed.manualNumber !== null && claimed.manualNumber !== undefined) {
      winNum = Number(claimed.manualNumber);
    } else if (claimed.manualColor || claimed.manualSize) {
      const candidates = getMatchingNumbers(claimed.manualColor, claimed.manualSize);
      const exposure = await calculateExposure(claimed.periodId);
      let best = candidates[0] ?? 0;
      let minP = exposure[best] ?? 0;
      for (const c of candidates) {
        if ((exposure[c] ?? 0) < minP) {
          minP = exposure[c];
          best = c;
        }
      }
      winNum = best;
    } else {
      winNum = Math.floor(Math.random() * 10);
    }
  } else {
    const setting = await AdminSetting.getCurrent();
    const forceHouse = claimed.totalBetsCount > 0 && (await shouldHouseWin(setting));
    if (forceHouse) {
      const exposure = await calculateExposure(claimed.periodId);
      winNum = Number(selectWinningOutcome([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], exposure, {}, true));
    } else {
      winNum = Math.floor(Math.random() * 10);
    }
  }

  const attr = WingoPeriod.getAttributesForNumber(winNum);
  const pendingBets = await WingoBet.find({ periodId: claimed.periodId, status: 'pending' });

  let totalPayout = 0;
  for (const bet of pendingBets) {
    const mult = evaluateBetMultiplier(bet, winNum, attr);
    if (mult > 0) {
      const payout = await calculatePayout(bet.amount, mult);
      const lockedBet = await WingoBet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        {
          $set: {
            status: 'won',
            commissionAmount: payout.commissionAmount,
            winAmount: payout.playerPayout,
          },
        },
        { new: true }
      );
      if (!lockedBet) continue;
      totalPayout += payout.playerPayout;

      const updatedUser = await User.findOneAndUpdate(
        { _id: lockedBet.user },
        { $inc: { balance: payout.playerPayout } },
        { new: true }
      );
      if (updatedUser) {
        const balanceAfter = round2(updatedUser.balance);
        const balanceBefore = round2(balanceAfter - payout.playerPayout);
        await Transaction.create({
          user: updatedUser._id,
          type: 'bet_won',
          amount: payout.playerPayout,
          balanceBefore,
          balanceAfter,
          status: 'completed',
          notes: `WinGo ${claimed.gameType} win ₹${payout.playerPayout} on Period #${claimed.periodId}`,
        });
      }
    } else {
      await WingoBet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0 } }
      );
    }
  }

  claimed.winningNumber = winNum;
  claimed.winningColor = attr.color;
  claimed.winningSize = attr.size;
  claimed.totalPayoutAmount = round2(totalPayout);
  claimed.status = 'completed';
  await claimed.save();

  return claimed;
};

export const getCurrentPeriod = async (gameType = '30s') => {
  const duration = GAME_TYPES[gameType] || 30;
  const now = new Date();
  const { ymd, dateStr, secondsSinceMidnight } = getIstParts(now);

  const slotIndex = Math.floor(secondsSinceMidnight / duration) + 1;
  const periodId = `${ymd}${String(duration).padStart(3, '0')}${String(slotIndex).padStart(5, '0')}`;

  const midnight = istMidnightUtc(dateStr);
  const startTime = new Date(midnight.getTime() + (slotIndex - 1) * duration * 1000);
  const endTime = new Date(startTime.getTime() + duration * 1000);
  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= LOCK_SECONDS;

  // Settle any previous expired periods for this gameType
  const expired = await WingoPeriod.find({
    gameType,
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const p of expired) {
    await settlePeriod(p);
  }

  let period = await WingoPeriod.findOne({ periodId });
  if (!period) {
    period = await WingoPeriod.create({
      periodId,
      gameType,
      startTime,
      endTime,
      status: isLocked ? 'locked' : 'betting',
    });
  } else {
    const targetStatus = isLocked ? 'locked' : 'betting';
    if (period.status !== 'completed' && period.status !== targetStatus) {
      period.status = targetStatus;
      await period.save();
    }
  }

  return {
    periodModel: period,
    game_type: gameType,
    period_id: periodId,
    duration,
    remaining_seconds: remainingSeconds,
    is_locked: isLocked,
  };
};

export const placeBet = async (user, gameType, betType, betSelection, unitPrice, multiplier) => {
  const validTypes = ['color', 'number', 'size', 'combination'];
  if (!validTypes.includes(String(betType))) {
    return { success: false, message: 'Invalid bet type.' };
  }
  const sel = String(betSelection ?? '').trim().toLowerCase();
  if (betType === 'color' && !['green', 'red', 'violet'].includes(sel)) {
    return { success: false, message: 'Invalid color selection.' };
  }
  if (betType === 'size' && !['big', 'small'].includes(sel)) {
    return { success: false, message: 'Invalid size selection.' };
  }
  if (betType === 'number' && !/^[0-9]$/.test(sel)) {
    return { success: false, message: 'Invalid number selection (0–9).' };
  }

  const uPrice = Number(unitPrice);
  const mult = Number(multiplier);
  if (!Number.isFinite(uPrice) || uPrice < 1 || !Number.isInteger(mult) || mult < 1 || mult > 1000) {
    return { success: false, message: 'Unit price must be >= ₹1 and multiplier between 1 and 1000.' };
  }

  const current = await getCurrentPeriod(gameType);
  if (current.is_locked) {
    return { success: false, message: 'Betting is locked for this round. Please wait.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.wingoMinBet ?? 1);
  const maxBet = Number(setting.wingoMaxBet ?? 50000);
  const amount = round2(uPrice * mult);

  if (!Number.isFinite(amount) || amount < minBet || amount > maxBet) {
    return { success: false, message: `Stake must be between ₹${minBet} and ₹${maxBet}.` };
  }

  const updatedUser = await User.findOneAndUpdate(
    { _id: user._id, balance: { $gte: amount } },
    { $inc: { balance: -amount } },
    { new: true }
  );
  if (!updatedUser) {
    return { success: false, message: 'Insufficient wallet balance.' };
  }

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter + amount);

  await Transaction.create({
    user: updatedUser._id,
    type: 'bet_placed',
    amount,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `WinGo ${gameType} bet (${betType}: ${betSelection}) on #${current.period_id}`,
  });

  const bet = await WingoBet.create({
    user: updatedUser._id,
    periodId: current.period_id,
    gameType,
    betType,
    betSelection: String(betSelection).toLowerCase(),
    unitPrice: Number(unitPrice),
    multiplier: Number(multiplier),
    amount,
  });

  await WingoPeriod.updateOne(
    { periodId: current.period_id },
    { $inc: { totalBetsCount: 1, totalBetAmount: amount } }
  );

  return {
    success: true,
    message: 'Bet placed successfully!',
    new_balance: balanceAfter,
    bet_id: String(bet._id),
    period_id: current.period_id,
  };
};
