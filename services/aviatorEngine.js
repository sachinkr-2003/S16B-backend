import crypto from 'crypto';
import AdminSetting from '../models/AdminSetting.js';
import AviatorBet from '../models/AviatorBet.js';
import AviatorRound from '../models/AviatorRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { getRoundPlayersCount, getRoundTotalPool } from '../utils/roundCrowd.js';
import { calculatePayout } from './gamePayoutService.js';
import { shouldHouseWin } from './houseProfitService.js';

export const BETTING_DURATION = 7;
export const CRASH_COOLDOWN = 3;
export const GROWTH_RATE = 0.065;

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round1 = (n) => Math.round((Number(n) + Number.EPSILON) * 10) / 10;

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// Deterministic PRNG seeded by roundId for realistic simulated room players
const mulberry32 = (seed) => {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const hashStringToUint32 = (str) => {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const makeSeedHash = (roundId, crashMultiplier) =>
  crypto
    .createHash('sha256')
    .update(`${roundId}:${crashMultiplier}:${env.jwtSecret}`)
    .digest('hex');

const formatRoundId = (date) => {
  const pad = (v) => String(v).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `AV${yy}${mm}${dd}${hh}${mi}${ss}${randInt(10, 99)}`;
};

export const calculateMultiplierAtTime = (flightSeconds, crashMultiplier) => {
  if (flightSeconds <= 0) return 1.0;
  const multiplier = round2(Math.exp(GROWTH_RATE * flightSeconds));
  return Math.min(crashMultiplier, Math.max(1.0, multiplier));
};

export const calculateFlightDuration = (crashMultiplier) => {
  if (crashMultiplier <= 1.0) return 0.5;
  const seconds = Math.log(crashMultiplier) / GROWTH_RATE;
  return Math.max(0.5, round2(seconds));
};

export const generateCrashMultiplier = (manualMultiplier = null) => {
  if (manualMultiplier !== null && Number(manualMultiplier) >= 1.0) {
    return round2(manualMultiplier);
  }

  // Idle / showcase auto-mode (0 real bets): always fly randomly above 2.00x
  const rand = randInt(1, 10000) / 100;

  if (rand <= 45.0) return round2(2.05 + randInt(0, 245) / 100);
  if (rand <= 75.0) return round2(4.51 + randInt(0, 599) / 100);
  if (rand <= 92.0) return round2(10.51 + randInt(0, 1749) / 100);
  return round2(28.01 + randInt(0, 9199) / 100);
};

export const createNewRound = async (forcedMultiplier = null) => {
  const now = new Date();
  const roundId = formatRoundId(now);

  let manualMultiplier = forcedMultiplier;
  if (manualMultiplier === null || manualMultiplier === undefined) {
    const setting = await AdminSetting.getCurrent();
    if (setting.aviatorManualMultiplier !== null && setting.aviatorManualMultiplier !== undefined) {
      manualMultiplier = Number(setting.aviatorManualMultiplier);
    }
  }

  const isManual = manualMultiplier !== null && manualMultiplier !== undefined && Number(manualMultiplier) >= 1.0;
  const crashMultiplier = generateCrashMultiplier(isManual ? manualMultiplier : null);
  const flightDurationSeconds = calculateFlightDuration(crashMultiplier);

  const startTime = now;
  const flightStartTime = new Date(startTime.getTime() + BETTING_DURATION * 1000);
  const crashTime = new Date(flightStartTime.getTime() + Math.round(flightDurationSeconds * 1000));
  const endTime = new Date(crashTime.getTime() + CRASH_COOLDOWN * 1000);
  const seedHash = makeSeedHash(roundId, crashMultiplier);

  return AviatorRound.create({
    roundId,
    startTime,
    flightStartTime,
    crashTime,
    endTime,
    crashMultiplier,
    status: 'betting',
    isManual,
    manualCrashMultiplier: isManual ? round2(manualMultiplier) : null,
    seedHash,
    totalBetsCount: 0,
    totalBetAmount: 0,
    totalPayoutAmount: 0,
  });
};

export const optimizeFlightCrashMultiplier = async (round) => {
  if (round.isManual) return;

  const bets = await AviatorBet.find({
    roundId: round.roundId,
    status: 'pending',
  });

  if (!bets.length) return;

  const setting = await AdminSetting.getCurrent();
  if (!setting.autoResultMode) return;

  const totalStake = bets.reduce((sum, b) => sum + Number(b.amount || 0), 0);
  const computeAutoLiability = (crashPoint) =>
    bets.reduce((sum, b) => {
      const auto = Number(b.autoCashout || 0);
      if (auto > 0 && auto < crashPoint) {
        return sum + Number(b.amount || 0) * auto;
      }
      return sum;
    }, 0);

  const houseWin = await shouldHouseWin(setting);
  let crashMultiplier;

  if (houseWin) {
    const distinctUsers = new Set(bets.map((b) => String(b.user)));
    const positiveAutos = bets
      .map((b) => Number(b.autoCashout || 0))
      .filter((a) => a > 1.0);
    const hasManualHold = bets.some((b) => !b.autoCashout || Number(b.autoCashout) <= 0);

    if (distinctUsers.size <= 1) {
      const minAuto = positiveAutos.length ? Math.min(...positiveAutos) : 0;
      if (minAuto > 1.02) {
        const cap = hasManualHold ? 1.05 : 1.12;
        const upper = Math.max(100, Math.min(Math.floor((minAuto - 0.02) * 100), Math.round(cap * 100)));
        crashMultiplier = round2(randInt(100, upper) / 100);
      } else if (minAuto > 0) {
        crashMultiplier = 1.0;
      } else {
        crashMultiplier = round2(randInt(100, 105) / 100);
      }
    } else {
      const candidates = new Set([1.0, 1.02, 1.05, 1.09, 1.14, 1.22, 1.32]);
      for (const a of positiveAutos) {
        if (a > 1.02 && a <= 1.45) {
          candidates.add(Math.max(1.0, round2(a - 0.02)));
        }
      }

      const profitable = Array.from(candidates)
        .filter((c) => computeAutoLiability(c) <= totalStake * 0.45)
        .map((c) => ({ crash: c, net: totalStake - computeAutoLiability(c) }))
        .sort((a, b) => b.net - a.net || a.crash - b.crash);

      if (profitable.length > 0) {
        const bestNet = profitable[0].net;
        const topOptions = profitable.filter((p) => Math.abs(p.net - bestNet) < 0.01);
        crashMultiplier = topOptions[randInt(0, topOptions.length - 1)].crash;
      } else {
        crashMultiplier = 1.0;
      }
    }
  } else {
    // Occasional player win round (kept controlled so overall house profit stays strong)
    const winRoll = randInt(1, 100);
    const desired = winRoll <= 75 ? round2(randInt(205, 295) / 100) : round2(randInt(296, 360) / 100);
    if (computeAutoLiability(desired) <= totalStake * 2.8) {
      crashMultiplier = desired;
    } else {
      crashMultiplier = round2(randInt(185, 235) / 100);
    }
  }

  const flightDurationSeconds = calculateFlightDuration(crashMultiplier);
  const crashTime = new Date(
    round.flightStartTime.getTime() + Math.round(flightDurationSeconds * 1000)
  );
  const endTime = new Date(crashTime.getTime() + CRASH_COOLDOWN * 1000);

  round.crashMultiplier = crashMultiplier;
  round.crashTime = crashTime;
  round.endTime = endTime;
  round.seedHash = makeSeedHash(round.roundId, crashMultiplier);
  await round.save();
};

export const executeCashout = async (bet, multiplier) => {
  const lockedBet = await AviatorBet.findOneAndUpdate(
    { _id: bet._id, status: 'pending' },
    { $set: { status: 'cashed_out', cashoutMultiplier: multiplier, cashedOutAt: new Date() } },
    { new: true }
  );

  if (!lockedBet) {
    return { success: false, message: 'Bet already settled.' };
  }

  const payout = await calculatePayout(lockedBet.amount, multiplier);
  const winAmount = payout.playerPayout;
  const commissionAmount = payout.commissionAmount;

  lockedBet.winAmount = winAmount;
  lockedBet.commissionAmount = commissionAmount;
  await lockedBet.save();

  const updatedUser = await User.findOneAndUpdate(
    { _id: lockedBet.user },
    { $inc: { balance: winAmount } },
    { new: true }
  );

  if (updatedUser) {
    const balanceAfter = round2(updatedUser.balance);
    const balanceBefore = round2(balanceAfter - winAmount);
    const feeNote = commissionAmount > 0 ? ` (Fee: ₹${commissionAmount})` : '';

    await Transaction.create({
      user: updatedUser._id,
      type: 'bet_won',
      amount: winAmount,
      balanceBefore,
      balanceAfter,
      status: 'completed',
      notes: `Won ₹${winAmount} at ${multiplier}x on Aviator Round #${lockedBet.roundId} (Slot ${lockedBet.betSlot})${feeNote}`,
    });
  }

  await AviatorRound.updateOne(
    { roundId: lockedBet.roundId },
    { $inc: { totalPayoutAmount: winAmount } }
  );

  return {
    success: true,
    message: `Cashed out at ${multiplier.toFixed(2)}x! Won ₹${winAmount.toFixed(2)}`,
    win_amount: winAmount,
    multiplier,
    new_balance: updatedUser ? round2(updatedUser.balance) : 0,
    bet_id: lockedBet._id,
  };
};

export const processAutoCashouts = async (round, currentMultiplier) => {
  const eligible = await AviatorBet.find({
    roundId: round.roundId,
    status: 'pending',
    autoCashout: { $ne: null, $lte: currentMultiplier },
  });

  for (const bet of eligible) {
    if (bet.autoCashout > 0 && bet.autoCashout < round.crashMultiplier) {
      await executeCashout(bet, Number(bet.autoCashout));
    }
  }
};

export const processCrashedBets = async (round) => {
  const unprocessedAutos = await AviatorBet.find({
    roundId: round.roundId,
    status: 'pending',
    autoCashout: { $ne: null, $lt: round.crashMultiplier },
  });

  for (const bet of unprocessedAutos) {
    if (bet.autoCashout > 0) {
      await executeCashout(bet, Number(bet.autoCashout));
    }
  }

  await AviatorBet.updateMany(
    { roundId: round.roundId, status: 'pending' },
    { $set: { status: 'lost', winAmount: 0, commissionAmount: 0 } }
  );
};

export const settleRound = async (round) => {
  if (round.status === 'completed') return round;
  await processCrashedBets(round);
  round.status = 'completed';
  await round.save();
  return round;
};

let roundTickPromise = null;

/**
 * Advance or fetch the active Aviator round (serialized to prevent duplicate round creation).
 */
export const getCurrentRound = async () => {
  if (roundTickPromise) {
    return roundTickPromise;
  }

  roundTickPromise = (async () => {
    const now = new Date();
    let activeRound = await AviatorRound.findOne({
      status: { $ne: 'completed' },
    }).sort({ _id: -1 });

    if (!activeRound || now >= activeRound.endTime) {
      if (activeRound) {
        await settleRound(activeRound);
      }
      activeRound = await createNewRound();
    }

    let status = 'betting';
    let currentMultiplier = 1.0;
    let remainingBettingSeconds = 0.0;
    let remainingCooldownSeconds = 0.0;
    let flightElapsedSeconds = 0.0;

    if (now < activeRound.flightStartTime) {
      status = 'betting';
      remainingBettingSeconds = Math.max(
        0,
        round1((activeRound.flightStartTime.getTime() - now.getTime()) / 1000)
      );
      if (activeRound.status !== 'betting') {
        activeRound.status = 'betting';
        await activeRound.save();
      }
    } else if (now < activeRound.crashTime) {
      if (activeRound.status !== 'flying') {
        await optimizeFlightCrashMultiplier(activeRound);
      }
      if (now >= activeRound.crashTime) {
        status = 'crashed';
        remainingCooldownSeconds = Math.max(
          0,
          round1((activeRound.endTime.getTime() - now.getTime()) / 1000)
        );
        currentMultiplier = Number(activeRound.crashMultiplier);
        if (activeRound.status !== 'crashed') {
          activeRound.status = 'crashed';
          await activeRound.save();
          await processCrashedBets(activeRound);
        }
      } else {
        status = 'flying';
        if (activeRound.status !== 'flying') {
          activeRound.status = 'flying';
          await activeRound.save();
        }

        flightElapsedSeconds = Math.max(
          0,
          round2((now.getTime() - activeRound.flightStartTime.getTime()) / 1000)
        );
        currentMultiplier = calculateMultiplierAtTime(
          flightElapsedSeconds,
          Number(activeRound.crashMultiplier)
        );

        await processAutoCashouts(activeRound, currentMultiplier);
      }
    } else if (now < activeRound.endTime) {
      status = 'crashed';
      remainingCooldownSeconds = Math.max(
        0,
        round1((activeRound.endTime.getTime() - now.getTime()) / 1000)
      );
      currentMultiplier = Number(activeRound.crashMultiplier);

      if (activeRound.status !== 'crashed') {
        activeRound.status = 'crashed';
        await activeRound.save();
        await processCrashedBets(activeRound);
      }
    } else {
      await settleRound(activeRound);
      activeRound = await createNewRound();
      status = 'betting';
      remainingBettingSeconds = BETTING_DURATION;
    }

    return {
      roundModel: activeRound,
      round_id: activeRound.roundId,
      status,
      current_multiplier: currentMultiplier,
      crash_multiplier: Number(activeRound.crashMultiplier),
      seed_hash: activeRound.seedHash,
      flight_elapsed_seconds: flightElapsedSeconds,
      remaining_betting_seconds: remainingBettingSeconds,
      betting_duration: BETTING_DURATION,
      remaining_cooldown_seconds: remainingCooldownSeconds,
      crash_cooldown: CRASH_COOLDOWN,
      server_timestamp: now.getTime(),
    };
  })();

  try {
    return await roundTickPromise;
  } finally {
    roundTickPromise = null;
  }
};

const activeSlotBetLocks = new Set();

export const placeBet = async (user, betSlot, amount, autoCashout = null) => {
  if (![1, 2].includes(betSlot)) {
    return { success: false, message: 'Invalid bet slot specified.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.aviatorMinBet ?? 10);
  const maxBet = Number(setting.aviatorMaxBet ?? 50000);
  const stake = round2(amount);

  if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
    return {
      success: false,
      message: `Bet amount must be between ₹${minBet} and ₹${maxBet}.`,
    };
  }

  if (autoCashout !== null && autoCashout !== undefined && (!Number.isFinite(Number(autoCashout)) || Number(autoCashout) < 1.01)) {
    return {
      success: false,
      message: 'Auto cash out multiplier must be at least 1.01x.',
    };
  }

  const roundData = await getCurrentRound();
  if (roundData.status !== 'betting') {
    return {
      success: false,
      message: 'Betting closed for current round. Please wait for next round.',
    };
  }

  const lockKey = `${roundData.round_id}:${user._id}:${betSlot}`;
  if (activeSlotBetLocks.has(lockKey)) {
    return {
      success: false,
      message: `Bet on slot ${betSlot} is already being processed.`,
    };
  }
  activeSlotBetLocks.add(lockKey);

  try {
    const existingBet = await AviatorBet.findOne({
      roundId: roundData.round_id,
      user: user._id,
      betSlot,
      status: { $in: ['pending', 'cashed_out'] },
    });

    if (existingBet) {
      return {
        success: false,
        message: `Bet on slot ${betSlot} already active for this round.`,
      };
    }

    const lockedUser = await User.findOneAndUpdate(
      { _id: user._id, balance: { $gte: stake } },
      { $inc: { balance: -stake } },
      { new: true }
    );

    if (!lockedUser) {
      return {
        success: false,
        message: 'Insufficient wallet balance. Please deposit funds.',
      };
    }

    const balanceAfter = round2(lockedUser.balance);
    const balanceBefore = round2(balanceAfter + stake);

    let bet;
    try {
      await Transaction.create({
        user: lockedUser._id,
        type: 'bet_placed',
        amount: stake,
        balanceBefore,
        balanceAfter,
        status: 'completed',
        notes: `Placed ₹${stake} on Aviator Round #${roundData.round_id} (Slot ${betSlot})`,
      });

      bet = await AviatorBet.create({
        user: lockedUser._id,
        roundId: roundData.round_id,
        betSlot,
        amount: stake,
        autoCashout: autoCashout ? round2(autoCashout) : null,
        status: 'pending',
      });
    } catch (err) {
      await User.updateOne({ _id: lockedUser._id }, { $inc: { balance: stake } }).catch(() => {});
      throw err;
    }

    await AviatorRound.updateOne(
      { roundId: roundData.round_id },
      { $inc: { totalBetsCount: 1, totalBetAmount: stake } }
    );

    return {
      success: true,
      message: `Bet of ₹${stake} placed successfully!`,
      bet: {
        id: bet._id,
        bet_slot: bet.betSlot,
        amount: bet.amount,
        auto_cashout: bet.autoCashout,
        status: bet.status,
      },
      new_balance: balanceAfter,
    };
  } finally {
    activeSlotBetLocks.delete(lockKey);
  }
};

export const cancelBet = async (user, betId) => {
  const bet = await AviatorBet.findOne({ _id: betId, user: user._id });
  if (!bet) {
    return { success: false, message: 'Bet not found.' };
  }
  if (bet.status !== 'pending') {
    return { success: false, message: 'Only pending bets can be cancelled.' };
  }

  const roundData = await getCurrentRound();
  if (roundData.round_id !== bet.roundId || roundData.status !== 'betting') {
    return {
      success: false,
      message: 'Bet cannot be cancelled once the plane has taken off.',
    };
  }

  const cancelledBet = await AviatorBet.findOneAndUpdate(
    { _id: bet._id, status: 'pending' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );

  if (!cancelledBet) {
    return { success: false, message: 'Bet already processed.' };
  }

  const refundAmount = Number(cancelledBet.amount);
  const updatedUser = await User.findOneAndUpdate(
    { _id: user._id },
    { $inc: { balance: refundAmount } },
    { new: true }
  );

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter - refundAmount);

  await AviatorRound.updateOne(
    { roundId: cancelledBet.roundId },
    { $inc: { totalBetsCount: -1, totalBetAmount: -refundAmount } }
  );

  await Transaction.create({
    user: user._id,
    type: 'bet_refund',
    amount: refundAmount,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `Refunded cancelled Aviator Bet #${cancelledBet._id} on Round #${cancelledBet.roundId}`,
  });

  return {
    success: true,
    message: 'Bet cancelled and amount refunded successfully!',
    new_balance: balanceAfter,
  };
};

export const placeDoubleBet = async (user, slotsPayload) => {
  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.aviatorMinBet ?? 10);
  const maxBet = Number(setting.aviatorMaxBet ?? 50000);

  const normalized = [];
  const seenSlots = new Set();
  for (const item of slotsPayload) {
    const betSlot = Number(item.betSlot);
    const stake = round2(item.amount);
    const autoCashout = item.autoCashout !== null && item.autoCashout !== undefined ? round2(item.autoCashout) : null;

    if (![1, 2].includes(betSlot) || seenSlots.has(betSlot)) {
      return { success: false, message: 'Duplicate or invalid bet slot specified.' };
    }
    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      return { success: false, message: `Each bet must be between ₹${minBet} and ₹${maxBet}.` };
    }
    if (autoCashout !== null && (!Number.isFinite(autoCashout) || autoCashout < 1.01)) {
      return { success: false, message: 'Auto cash out multiplier must be at least 1.01x.' };
    }
    seenSlots.add(betSlot);
    normalized.push({ betSlot, stake, autoCashout });
  }

  if (normalized.length === 0) {
    return { success: false, message: 'At least one bet slot is required.' };
  }

  const roundData = await getCurrentRound();
  if (roundData.status !== 'betting') {
    return { success: false, message: 'Betting closed for current round. Please wait for next round.' };
  }

  const lockKeys = normalized.map((n) => `${roundData.round_id}:${user._id}:${n.betSlot}`);
  if (lockKeys.some((k) => activeSlotBetLocks.has(k))) {
    return { success: false, message: 'A bet request for one of these slots is already in progress.' };
  }
  lockKeys.forEach((k) => activeSlotBetLocks.add(k));

  try {
    const existingBets = await AviatorBet.find({
      roundId: roundData.round_id,
      user: user._id,
      betSlot: { $in: normalized.map((n) => n.betSlot) },
      status: { $in: ['pending', 'cashed_out'] },
    });

    if (existingBets.length > 0) {
      return {
        success: false,
        message: `Slot ${existingBets[0].betSlot} already has an active bet in this round.`,
      };
    }

    const totalStake = round2(normalized.reduce((sum, n) => sum + n.stake, 0));
    const lockedUser = await User.findOneAndUpdate(
      { _id: user._id, balance: { $gte: totalStake } },
      { $inc: { balance: -totalStake } },
      { new: true }
    );

    if (!lockedUser) {
      return {
        success: false,
        message: `Insufficient balance for double bet (₹${totalStake.toFixed(2)} required).`,
      };
    }

    let runningBalance = round2(lockedUser.balance + totalStake);
    const createdBets = [];
    const createdBetIds = [];
    const createdTxIds = [];
    try {
      for (const item of normalized) {
        const balanceBefore = runningBalance;
        const balanceAfter = round2(balanceBefore - item.stake);
        runningBalance = balanceAfter;

        const tx = await Transaction.create({
          user: lockedUser._id,
          type: 'bet_placed',
          amount: item.stake,
          balanceBefore,
          balanceAfter,
          status: 'completed',
          notes: `Placed ₹${item.stake} on Aviator Round #${roundData.round_id} (Slot ${item.betSlot})`,
        });
        createdTxIds.push(tx._id);

        const bet = await AviatorBet.create({
          user: lockedUser._id,
          roundId: roundData.round_id,
          betSlot: item.betSlot,
          amount: item.stake,
          autoCashout: item.autoCashout,
          status: 'pending',
        });
        createdBetIds.push(bet._id);

        createdBets.push({
          id: bet._id,
          bet_slot: bet.betSlot,
          amount: bet.amount,
          auto_cashout: bet.autoCashout,
          status: bet.status,
        });
      }
    } catch (err) {
      if (createdBetIds.length) {
        await AviatorBet.deleteMany({ _id: { $in: createdBetIds } }).catch(() => {});
      }
      if (createdTxIds.length) {
        await Transaction.deleteMany({ _id: { $in: createdTxIds } }).catch(() => {});
      }
      await User.updateOne({ _id: lockedUser._id }, { $inc: { balance: totalStake } }).catch(() => {});
      throw err;
    }

    await AviatorRound.updateOne(
      { roundId: roundData.round_id },
      { $inc: { totalBetsCount: createdBets.length, totalBetAmount: totalStake } }
    );

    return {
      success: true,
      message: `Double bet of ₹${totalStake.toFixed(2)} placed across ${createdBets.length} panel(s)!`,
      bets: createdBets,
      new_balance: round2(lockedUser.balance),
    };
  } finally {
    lockKeys.forEach((k) => activeSlotBetLocks.delete(k));
  }
};

export const cashOutAll = async (user) => {
  const roundData = await getCurrentRound();
  const crashMultiplier = Number(roundData.crash_multiplier);
  const serverMultiplier = Number(roundData.current_multiplier);

  if (roundData.status !== 'flying' || serverMultiplier >= crashMultiplier) {
    return {
      success: false,
      message: roundData.status === 'crashed' ? 'Plane flew away! Better luck next time.' : 'Game is not in flight.',
    };
  }

  const pendingBets = await AviatorBet.find({
    roundId: roundData.round_id,
    user: user._id,
    status: 'pending',
  }).sort({ betSlot: 1 });

  if (!pendingBets.length) {
    return { success: false, message: 'No active pending bets found to cash out.' };
  }

  const settled = [];
  let totalWin = 0;
  let latestBalance = Number(user.balance);
  for (const bet of pendingBets) {
    let targetMult = serverMultiplier;
    if (bet.autoCashout && serverMultiplier >= bet.autoCashout && bet.autoCashout < crashMultiplier) {
      targetMult = Number(bet.autoCashout);
    }
    const res = await executeCashout(bet, targetMult);
    if (res.success) {
      totalWin = round2(totalWin + Number(res.win_amount || 0));
      latestBalance = Number(res.new_balance ?? latestBalance);
      settled.push({
        bet_slot: bet.betSlot,
        bet_id: res.bet_id,
        win_amount: res.win_amount,
        multiplier: res.multiplier,
      });
    }
  }

  if (!settled.length) {
    return { success: false, message: 'Bets already settled.' };
  }

  return {
    success: true,
    message: `Cashed out ${settled.length} bet(s) for ₹${totalWin.toFixed(2)}!`,
    settled,
    total_win_amount: totalWin,
    multiplier: serverMultiplier,
    new_balance: round2(latestBalance),
  };
};

export const cashOut = async (user, betSlot) => {
  const roundData = await getCurrentRound();
  const crashMultiplier = Number(roundData.crash_multiplier);
  const serverMultiplier = Number(roundData.current_multiplier);

  if (roundData.status !== 'flying' || serverMultiplier >= crashMultiplier) {
    return {
      success: false,
      message:
        roundData.status === 'crashed'
          ? 'Plane flew away! Better luck next time.'
          : 'Game is not in flight.',
    };
  }

  const bet = await AviatorBet.findOne({
    roundId: roundData.round_id,
    user: user._id,
    betSlot,
    status: 'pending',
  });

  if (!bet) {
    return {
      success: false,
      message: 'No active pending bet found for this slot.',
    };
  }

  // Respect auto-cashout cap if reached on the server clock
  let targetMultiplier = serverMultiplier;
  if (bet.autoCashout && serverMultiplier >= bet.autoCashout && bet.autoCashout < crashMultiplier) {
    targetMultiplier = Number(bet.autoCashout);
  }

  return executeCashout(bet, targetMultiplier);
};

export const getRecentMultipliers = async (limit = 20) => {
  const rounds = await AviatorRound.find({ status: 'completed' })
    .sort({ _id: -1 })
    .limit(limit)
    .select('crashMultiplier');

  return rounds.map((r) => Number(r.crashMultiplier));
};

export const getRoomBets = async (roundData) => {
  const roundId = String(roundData.round_id);
  const roundStatus = String(roundData.status || 'betting');
  const currentMultiplier = Number(roundData.current_multiplier || 1.0);
  const crashMultiplier = Number(roundData.crash_multiplier || 1.0);

  const dbBets = await AviatorBet.find({ roundId, status: { $ne: 'cancelled' } })
    .populate('user', 'name phone')
    .sort({ _id: 1 });

  const realBets = dbBets.map((b) => {
    let playerName = b.user?.name || 'Player';
    if (b.user?.phone && b.user.phone.length >= 5) {
      playerName = `${b.user.phone.slice(0, 3)}***${b.user.phone.slice(-2)}`;
    }
    return {
      id: String(b._id),
      player: playerName,
      bet_slot: b.betSlot,
      amount: Number(b.amount),
      multiplier: b.cashoutMultiplier ? Number(b.cashoutMultiplier) : null,
      win_amount: Number(b.winAmount || 0),
      status: b.status,
    };
  });

  const rng = mulberry32(hashStringToUint32(roundId));
  const randRange = (min, max) => Math.floor(rng() * (max - min + 1)) + min;

  const names = [
    'Aarav', 'Rohit', 'Suresh', 'Priya', 'Ankit', 'Amit', 'Neha', 'Deepak',
    'Pooja', 'Sanjay', 'Kunal', 'Ajay', 'Sunita', 'Vishal', 'Ritu', 'Ravi',
    'Manish', 'Vikram', 'Rahul', 'Rajesh', 'Mohit', 'Karan', 'Gaurav', 'Vikas',
    'Sachin', 'Pankaj', 'Dinesh', 'Manoj', 'Akash', 'Sunny', 'Harsh', 'Arjun',
  ];
  const commonAmounts = [
    100, 150, 200, 250, 300, 500, 500, 750, 1000, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000,
  ];
  const prefixes = ['98', '97', '96', '94', '91', '88', '70', '85', '99'];

  const simulatedBets = [];
  for (let i = 0; i < 36; i += 1) {
    const playerName =
      i % 2 === 0
        ? `${names[randRange(0, names.length - 1)]}***${randRange(1, 9)}`
        : `${prefixes[randRange(0, prefixes.length - 1)]}${randRange(10, 99)}***${randRange(10, 99)}`;

    const amount = Number(commonAmounts[randRange(0, commonAmounts.length - 1)]);
    const roll = randRange(1, 100);
    // Keep players spread across early, mid, high multipliers, and crash holdouts (stay In Flight until the end)
    let targetMult = null;
    if (roll <= 18) targetMult = round2(randRange(130, 240) / 100);
    else if (roll <= 40) targetMult = round2(randRange(240, 650) / 100);
    else if (roll <= 62) targetMult = round2(randRange(650, 2500) / 100);
    else if (roll <= 78) targetMult = round2(randRange(2500, 12000) / 100);
    else if (roll <= 88) targetMult = round2(randRange(12000, 45000) / 100);
    else targetMult = null; // Holds until round crashes

    let status;
    let mult = null;
    let winAmt = 0;

    if (roundStatus === 'betting') {
      status = 'waiting';
    } else if (roundStatus === 'flying') {
      if (targetMult !== null && currentMultiplier >= targetMult) {
        status = 'cashed_out';
        mult = targetMult;
        winAmt = round2(amount * targetMult);
      } else {
        status = 'in_flight';
      }
    } else if (targetMult !== null && crashMultiplier >= targetMult) {
      status = 'cashed_out';
      mult = targetMult;
      winAmt = round2(amount * targetMult);
    } else {
      status = 'lost';
    }

    simulatedBets.push({
      id: `sim_${i}`,
      player: playerName,
      bet_slot: 1,
      amount,
      multiplier: mult,
      win_amount: winAmt,
      status,
    });
  }

  return [...realBets, ...simulatedBets];
};

/**
 * Build public state payload (never leaks crash_multiplier before crash).
 */
export const buildPublicStatusPayload = async (roundData = null) => {
  const data = roundData || (await getCurrentRound());
  const setting = await AdminSetting.getCurrent();
  const isRevealed = data.status === 'crashed' || data.status === 'completed';
  const roomBets = await getRoomBets(data);
  const realBetsCount = roomBets.filter((b) => !String(b.id).startsWith('sim_')).length;
  const realPool = roomBets.reduce((s, b) => s + Number(b.amount || 0), 0);
  const roundPlayersCount = getRoundPlayersCount('aviator', data.round_id, realBetsCount);
  const roundTotalPool = getRoundTotalPool('aviator', data.round_id, roundPlayersCount, realPool);

  return {
    success: true,
    is_active: setting.isGameActive('aviator'),
    round_id: data.round_id,
    status: data.status,
    current_multiplier: data.current_multiplier,
    crash_multiplier: isRevealed ? data.crash_multiplier : null,
    seed_hash: data.seed_hash,
    flight_elapsed_seconds: data.flight_elapsed_seconds,
    remaining_betting_seconds: data.remaining_betting_seconds,
    betting_duration: data.betting_duration,
    remaining_cooldown_seconds: data.remaining_cooldown_seconds,
    crash_cooldown: data.crash_cooldown,
    server_timestamp: data.server_timestamp,
    recent_multipliers: await getRecentMultipliers(20),
    room_bets: roomBets,
    round_players_count: roundPlayersCount,
    round_total_pool: roundTotalPool,
    min_bet: Number(setting.aviatorMinBet ?? 10),
    max_bet: Number(setting.aviatorMaxBet ?? 50000),
  };
};

let engineInterval = null;

/**
 * Start single authoritative server-side game loop broadcasting over Socket.IO.
 */
export const startAviatorLoop = (io) => {
  if (engineInterval) return;

  engineInterval = setInterval(async () => {
    try {
      const roundData = await getCurrentRound();
      const publicPayload = await buildPublicStatusPayload(roundData);

      io.to('aviator-public').emit('aviator:state', publicPayload);

      // Admin room also receives target crash_multiplier in real time
      io.to('aviator-admin').emit('aviator:admin-state', {
        ...publicPayload,
        crash_multiplier: roundData.crash_multiplier,
        is_manual: Boolean(roundData.roundModel?.isManual),
      });
    } catch (error) {
      console.error('Aviator loop tick error:', error.message);
    }
  }, 200);
};
