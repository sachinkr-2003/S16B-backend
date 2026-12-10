import crypto from 'crypto';
import AdminSetting from '../models/AdminSetting.js';
import RouletteBet from '../models/RouletteBet.js';
import RouletteRound from '../models/RouletteRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { calculatePayout } from './gamePayoutService.js';
import { shouldHouseWin } from './houseProfitService.js';
import { getIstParts, istMidnightUtc, round2 } from '../utils/istTime.js';

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
export const LOCK_COUNTDOWN = 10;
export const SPIN_DURATION = 7;
export const RESULT_DURATION = 3;

export const getColorForNumber = (n) => {
  const num = Number(n);
  if (num === 0) return 'green';
  return RED_NUMBERS.includes(num) ? 'red' : 'black';
};

export const getOddsForBet = (betType, betValue, setting) => {
  const redMult = Number(setting?.rouletteRedMultiplier ?? 5.0);
  const blackMult = Number(setting?.rouletteBlackMultiplier ?? 7.0);

  if (betType === 'straight') {
    const num = Number(betValue);
    if (num === 0) return 36.0;
    return RED_NUMBERS.includes(num) ? redMult : blackMult;
  }
  if (betType === 'red') return redMult;
  if (betType === 'black') return blackMult;
  if (['even', 'odd', 'low', 'high'].includes(betType)) return 2.0;
  if (['dozen1', 'dozen2', 'dozen3', 'col1', 'col2', 'col3'].includes(betType)) return 3.0;
  if (betType === 'split') return 18.0;
  if (betType === 'street') return 12.0;
  if (betType === 'corner') return 9.0;
  if (betType === 'line') return 6.0;
  return 0;
};

export const doesBetWin = (betType, betValue, winNum) => {
  const n = Number(winNum);
  const color = getColorForNumber(n);

  if (betType === 'straight') return Number(betValue) === n;
  if (betType === 'red') return color === 'red';
  if (betType === 'black') return color === 'black';
  if (betType === 'even') return n !== 0 && n % 2 === 0;
  if (betType === 'odd') return n !== 0 && n % 2 === 1;
  if (betType === 'low') return n >= 1 && n <= 18;
  if (betType === 'high') return n >= 19 && n <= 36;
  if (betType === 'dozen1') return n >= 1 && n <= 12;
  if (betType === 'dozen2') return n >= 13 && n <= 24;
  if (betType === 'dozen3') return n >= 25 && n <= 36;
  if (betType === 'col1') return n !== 0 && n % 3 === 1;
  if (betType === 'col2') return n !== 0 && n % 3 === 2;
  if (betType === 'col3') return n !== 0 && n % 3 === 0;
  if (['split', 'street', 'corner', 'line'].includes(betType)) {
    const nums = String(betValue).split(',').map((x) => Number(x.trim()));
    return nums.includes(n);
  }
  return false;
};

const pickBiasedCandidate = (candidates, setting) => {
  const redW = Number(setting.rouletteRedWeight ?? 70);
  const blackW = Number(setting.rouletteBlackWeight ?? 29);
  const greenW = Number(setting.rouletteGreenWeight ?? 1);

  const weights = candidates.map((n) => {
    const c = getColorForNumber(n);
    if (c === 'red') return Math.max(0.1, redW / 18);
    if (c === 'black') return Math.max(0.1, blackW / 18);
    return Math.max(0.1, greenW);
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[0];
};

const generateBiasedWinningNumber = (setting) => {
  const redW = Number(setting.rouletteRedWeight ?? 70);
  const blackW = Number(setting.rouletteBlackWeight ?? 29);
  const greenW = Number(setting.rouletteGreenWeight ?? 1);
  const total = redW + blackW + greenW;
  const r = Math.random() * total;

  let chosenColor = 'red';
  if (r <= greenW) chosenColor = 'green';
  else if (r <= greenW + blackW) chosenColor = 'black';

  if (chosenColor === 'green') return 0;
  const pool = chosenColor === 'red' ? RED_NUMBERS : WHEEL_ORDER.filter((n) => n !== 0 && !RED_NUMBERS.includes(n));
  return pool[Math.floor(Math.random() * pool.length)];
};

export const determineLeastLiabilityNumber = async (roundId, setting) => {
  const bets = await RouletteBet.find({ roundId, status: 'pending' });
  const liability = {};
  for (let num = 0; num <= 36; num += 1) {
    let payout = 0;
    for (const b of bets) {
      if (doesBetWin(b.betType, b.betValue, num)) {
        payout += Number(b.betAmount) * Number(b.odds);
      }
    }
    liability[num] = round2(payout);
  }

  const values = Object.values(liability);
  const minVal = Math.min(...values);
  const tied = [];
  for (let num = 0; num <= 36; num += 1) {
    if (Math.abs(liability[num] - minVal) < 0.01) tied.push(num);
  }
  return pickBiasedCandidate(tied, setting);
};

export const settleRound = async (round) => {
  const claimed = await RouletteRound.findOneAndUpdate(
    { _id: round._id, status: { $in: ['betting', 'spinning'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return RouletteRound.findById(round._id);

  const setting = await AdminSetting.getCurrent();
  const pendingBets = await RouletteBet.find({ roundId: claimed.roundId, status: 'pending' });

  let winNum;
  if (claimed.isManual && claimed.manualNumber !== null && claimed.manualNumber !== undefined) {
    winNum = Number(claimed.manualNumber);
  } else if (setting.rouletteManualNumber !== null && setting.rouletteManualNumber !== undefined) {
    winNum = Number(setting.rouletteManualNumber);
    claimed.isManual = true;
    claimed.manualNumber = winNum;
  } else if (
    setting.rouletteControlMode === 'admin_profit' ||
    (pendingBets.length > 0 && (await shouldHouseWin(setting)))
  ) {
    winNum = await determineLeastLiabilityNumber(claimed.roundId, setting);
  } else {
    winNum = generateBiasedWinningNumber(setting);
  }

  const winColor = getColorForNumber(winNum);
  const wheelIndex = WHEEL_ORDER.indexOf(winNum);
  const angle = round2(wheelIndex * (360 / 37));

  claimed.winningNumber = winNum;
  claimed.winningColor = winColor;
  claimed.wheelIndex = wheelIndex;
  claimed.angle = angle;

  let totalPayout = 0;
  for (const bet of pendingBets) {
    if (doesBetWin(bet.betType, bet.betValue, winNum)) {
      const payout = await calculatePayout(bet.betAmount, bet.odds);
      const lockedBet = await RouletteBet.findOneAndUpdate(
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
          notes: `Roulette win ₹${payout.playerPayout} (#${winNum} ${winColor}) on #${claimed.roundId}`,
        });
      }
    } else {
      await RouletteBet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0 } }
      );
    }
  }

  claimed.totalPayoutAmount = round2(totalPayout);
  claimed.status = 'completed';
  await claimed.save();

  if (claimed.isManual && setting.rouletteManualNumber !== null) {
    setting.rouletteManualNumber = null;
    setting.rouletteControlMode = 'fair';
    await setting.save();
  }

  return claimed;
};

export const getCurrentRound = async () => {
  const setting = await AdminSetting.getCurrent();
  const duration = Math.max(20, Number(setting.rouletteRoundDuration || 30));
  const now = new Date();
  const { ymd, dateStr, secondsSinceMidnight } = getIstParts(now);

  const slotIndex = Math.floor(secondsSinceMidnight / duration) + 1;
  const roundId = `ROU${ymd}${String(slotIndex).padStart(5, '0')}`;
  const midnight = istMidnightUtc(dateStr);
  const startTime = new Date(midnight.getTime() + (slotIndex - 1) * duration * 1000);
  const endTime = new Date(startTime.getTime() + duration * 1000);
  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= LOCK_COUNTDOWN;

  const expired = await RouletteRound.find({
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const r of expired) {
    await settleRound(r);
  }

  let round = await RouletteRound.findOne({ roundId });
  if (!round) {
    const seedHash = crypto.createHash('sha256').update(`${roundId}:${env.jwtSecret}`).digest('hex');
    round = await RouletteRound.create({
      roundId,
      startTime,
      endTime,
      seedHash,
      status: isLocked ? 'spinning' : 'betting',
    });
  }

  let phase = 'betting';
  if (isLocked) {
    if (round.status !== 'completed') {
      await settleRound(round);
    }
    phase = remainingSeconds <= RESULT_DURATION ? 'result' : 'spinning';
  }

  return {
    roundModel: round,
    round_id: roundId,
    duration,
    remaining_seconds: remainingSeconds,
    betting_duration: duration - LOCK_COUNTDOWN,
    spin_duration: SPIN_DURATION,
    result_duration: RESULT_DURATION,
    betting_seconds: Math.max(0, remainingSeconds - LOCK_COUNTDOWN),
    spinning_seconds: phase === 'spinning' ? remainingSeconds - RESULT_DURATION : 0,
    result_seconds: phase === 'result' ? remainingSeconds : 0,
    is_locked: isLocked,
    phase,
    status: isLocked ? 'spinning' : 'betting',
  };
};

export const placeBets = async (user, betsInput) => {
  if (!Array.isArray(betsInput) || betsInput.length === 0) {
    return { success: false, message: 'At least one roulette bet is required.' };
  }

  const current = await getCurrentRound();
  if (current.is_locked) {
    return { success: false, message: 'Betting is locked! Wheel is spinning.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.rouletteMinBet ?? 10);
  const maxBet = Number(setting.rouletteMaxBet ?? 25000);

  let totalStake = 0;
  const prepared = [];

  for (const b of betsInput) {
    const betType = String(b.type || '').trim();
    const betValue = String(b.value ?? betType).trim();
    const amount = round2(b.amount);
    const odds = getOddsForBet(betType, betValue, setting);

    if (odds <= 0) {
      return { success: false, message: `Invalid roulette bet type: ${betType}` };
    }
    if (!Number.isFinite(amount) || amount < minBet || amount > maxBet) {
      return { success: false, message: `Each chip bet must be between ₹${minBet} and ₹${maxBet}.` };
    }

    totalStake = round2(totalStake + amount);
    prepared.push({ betType, betValue, betAmount: amount, odds });
  }

  if (!Number.isFinite(totalStake) || totalStake <= 0) {
    return { success: false, message: 'Invalid total stake.' };
  }

  const updatedUser = await User.findOneAndUpdate(
    { _id: user._id, balance: { $gte: totalStake } },
    { $inc: { balance: -totalStake } },
    { new: true }
  );
  if (!updatedUser) {
    return { success: false, message: 'Insufficient wallet balance.' };
  }

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter + totalStake);

  await Transaction.create({
    user: updatedUser._id,
    type: 'bet_placed',
    amount: totalStake,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `Roulette ${prepared.length} bet(s) ₹${totalStake} on Round #${current.round_id}`,
  });

  const created = await RouletteBet.insertMany(
    prepared.map((p) => ({
      user: updatedUser._id,
      roundId: current.round_id,
      ...p,
    }))
  );

  await RouletteRound.updateOne(
    { roundId: current.round_id },
    { $inc: { totalBetsCount: prepared.length, totalBetAmount: totalStake } }
  );

  return {
    success: true,
    message: `${prepared.length} bet(s) confirmed!`,
    new_balance: balanceAfter,
    total_stake: totalStake,
    round_id: current.round_id,
    bets: created.map((c) => ({
      id: String(c._id),
      bet_type: c.betType,
      bet_value: c.betValue,
      bet_amount: c.betAmount,
      odds: c.odds,
      status: c.status,
    })),
  };
};
