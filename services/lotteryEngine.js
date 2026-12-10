import AdminSetting from '../models/AdminSetting.js';
import Bet from '../models/Bet.js';
import GameSlot from '../models/GameSlot.js';
import Result, { SLOT_KEYS } from '../models/Result.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { calculatePayout } from './gamePayoutService.js';
import { shouldHouseWin } from './houseProfitService.js';
import { crc32, getIstNow, getIstParts, istDateTimeToUtc, round2 } from '../utils/istTime.js';

export const generate10Numbers = (dateStr, slotTime) => {
  const hash = crc32(`${dateStr}_${slotTime}`);
  const out = {};
  SLOT_KEYS.forEach((key, idx) => {
    const val = Math.floor(Math.abs(Math.sin(hash + idx * 97) * 100)) % 100;
    out[key] = String(val).padStart(2, '0');
  });
  return out;
};

export const getSlotScheduleStatus = async (now = new Date()) => {
  await GameSlot.ensureDefaults();
  const slots = await GameSlot.find({ isActive: true }).sort({ displayOrder: 1 });
  const setting = await AdminSetting.getCurrent();
  const lockMinutes = Number(setting.bettingLockMinutes ?? 2);
  const { dateStr: todayStr } = getIstParts(now);

  const yesterday = new Date(now.getTime() - 86400000);
  const { dateStr: yesterdayStr } = getIstParts(yesterday);
  const tomorrow = new Date(now.getTime() + 86400000);
  const { dateStr: tomorrowStr } = getIstParts(tomorrow);

  const allSlotsToday = slots.map((s) => {
    const slotDt = istDateTimeToUtc(todayStr, s.slotTime);
    const genDt = new Date(slotDt.getTime() - lockMinutes * 60000);
    return {
      slot_time: s.slotTime,
      result_date: todayStr,
      slot_datetime: slotDt,
      gen_datetime: genDt,
      is_generated: now >= genDt,
      is_betting_open: now < genDt,
    };
  });

  const generatedToday = allSlotsToday.filter((s) => s.is_generated);
  let currentPublishedSlot = generatedToday.length > 0 ? generatedToday[generatedToday.length - 1] : null;
  if (!currentPublishedSlot && slots.length > 0) {
    const lastSlot = slots[slots.length - 1];
    const slotDt = istDateTimeToUtc(yesterdayStr, lastSlot.slotTime);
    const genDt = new Date(slotDt.getTime() - lockMinutes * 60000);
    currentPublishedSlot = {
      slot_time: lastSlot.slotTime,
      result_date: yesterdayStr,
      slot_datetime: slotDt,
      gen_datetime: genDt,
      is_generated: true,
      is_betting_open: false,
    };
  }

  let nextUpcomingSlot = allSlotsToday.find((s) => !s.is_generated) || null;
  if (!nextUpcomingSlot && slots.length > 0) {
    const firstSlot = slots[0];
    const slotDt = istDateTimeToUtc(tomorrowStr, firstSlot.slotTime);
    const genDt = new Date(slotDt.getTime() - lockMinutes * 60000);
    nextUpcomingSlot = {
      slot_time: firstSlot.slotTime,
      result_date: tomorrowStr,
      slot_datetime: slotDt,
      gen_datetime: genDt,
      is_generated: false,
      is_betting_open: now < genDt,
    };
  }

  return {
    now,
    nowIst: getIstNow(now),
    todayStr,
    lockMinutes,
    currentPublishedSlot,
    nextUpcomingSlot,
    allSlotsToday,
  };
};

export const generateOptimized10Numbers = async (dateStr, slotTime, forceHouseProfit = true) => {
  const bets = await Bet.find({ resultDate: dateStr, slotTime, status: { $ne: 'cancelled' } });
  if (!bets.length) {
    return generate10Numbers(dateStr, slotTime);
  }

  const fallbackNumbers = generate10Numbers(dateStr, slotTime);
  const out = {};
  for (const col of SLOT_KEYS) {
    const colBets = bets.filter((b) => b.slotKey === col);
    if (!colBets.length) {
      out[col] = fallbackNumbers[col];
      continue;
    }

    const liability = {};
    for (const b of colBets) {
      liability[b.chosenNumber] = (liability[b.chosenNumber] || 0) + Number(b.amount) * Number(b.winMultiplier);
    }

    const bettedNums = Object.keys(liability);
    if (forceHouseProfit) {
      if (bettedNums.length === 1) {
        const zeroNums = [];
        for (let i = 0; i < 100; i += 1) {
          const s = String(i).padStart(2, '0');
          if (!liability[s]) zeroNums.push(s);
        }
        out[col] = zeroNums[Math.floor(Math.random() * zeroNums.length)];
      } else {
        const sorted = bettedNums.sort((a, b) => liability[a] - liability[b]);
        const minLiab = liability[sorted[0]];
        const tied = sorted.filter((n) => Math.abs(liability[n] - minLiab) < 0.01);
        out[col] = tied[Math.floor(Math.random() * tied.length)];
      }
    } else {
      const sorted = bettedNums.sort((a, b) => liability[a] - liability[b]);
      const top3 = sorted.slice(0, 3);
      out[col] = top3[Math.floor(Math.random() * top3.length)];
    }
  }

  return out;
};

export const evaluateBetsForSlot = async (result) => {
  const bets = await Bet.find({
    resultDate: result.resultDate,
    slotTime: result.slotTime,
    status: { $ne: 'cancelled' },
  });

  for (const bet of bets) {
    const winningNum = result[bet.slotKey];
    const isWin = winningNum && bet.chosenNumber === winningNum;

    if (isWin && bet.status !== 'won') {
      const payout = await calculatePayout(bet.amount, bet.winMultiplier);
      const claimedWin = await Bet.findOneAndUpdate(
        { _id: bet._id, status: { $in: ['pending', 'lost'] } },
        {
          $set: {
            status: 'won',
            commissionAmount: payout.commissionAmount,
            winAmount: payout.playerPayout,
            evaluatedAt: new Date(),
          },
        },
        { new: true }
      );
      if (!claimedWin) continue;

      const updatedUser = await User.findOneAndUpdate(
        { _id: claimedWin.user },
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
          notes: `Lottery Win ₹${payout.playerPayout} (${claimedWin.slotKey}: ${claimedWin.chosenNumber}) on ${claimedWin.resultDate} ${claimedWin.slotTime}`,
        });
      }
    } else if (!isWin && bet.status === 'won') {
      const prevWin = Number(bet.winAmount || 0);
      const claimedReversal = await Bet.findOneAndUpdate(
        { _id: bet._id, status: 'won' },
        {
          $set: {
            status: 'lost',
            winAmount: 0,
            commissionAmount: 0,
            evaluatedAt: new Date(),
          },
        },
        { new: true }
      );
      if (!claimedReversal) continue;

      if (prevWin > 0) {
        const updatedUser = await User.findOneAndUpdate(
          { _id: claimedReversal.user },
          { $inc: { balance: -prevWin } },
          { new: true }
        );
        if (updatedUser) {
          const balanceAfter = round2(updatedUser.balance);
          const balanceBefore = round2(balanceAfter + prevWin);
          await Transaction.create({
            user: updatedUser._id,
            type: 'admin_adjustment',
            amount: prevWin,
            balanceBefore,
            balanceAfter,
            status: 'completed',
            notes: `Lottery result override reversal for ${claimedReversal.resultDate} ${claimedReversal.slotTime} (${claimedReversal.slotKey})`,
          });
        }
      }
    } else if (!isWin && bet.status === 'pending') {
      await Bet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0, evaluatedAt: new Date() } }
      );
    }
  }
};

const activeLotterySettlements = new Map();

export const publishResultAndProcessPayouts = async (
  slotTime,
  resultDate,
  overrideNumbers = null,
  adminId = null
) => {
  const lockKey = `${resultDate}:${slotTime}`;
  while (activeLotterySettlements.has(lockKey)) {
    await activeLotterySettlements.get(lockKey);
  }

  const run = (async () => {
    const setting = await AdminSetting.getCurrent();
    const lockMinutes = Number(setting.bettingLockMinutes ?? 2);
    const slotDt = istDateTimeToUtc(resultDate, slotTime);
    const genDt = new Date(slotDt.getTime() - lockMinutes * 60000);

    let result = await Result.findOne({ resultDate, slotTime });
    let numbers;
    let isManual = false;

    if (overrideNumbers) {
      numbers = overrideNumbers;
      isManual = true;
    } else if (result && result.isManual) {
      numbers = result.getNumbersArray();
      isManual = true;
    } else {
      const forceHouse = await shouldHouseWin(setting);
      numbers = await generateOptimized10Numbers(resultDate, slotTime, forceHouse);
    }

    if (!result) {
      result = new Result({ resultDate, slotTime, slotDatetime: slotDt, genDatetime: genDt });
    }

    for (const col of SLOT_KEYS) {
      result[col] = numbers[col];
    }
    result.status = 'published';
    result.isManual = isManual;
    if (adminId) result.createdBy = adminId;
    await result.save();

    await evaluateBetsForSlot(result);
    return result;
  })();

  activeLotterySettlements.set(lockKey, run);
  try {
    return await run;
  } finally {
    if (activeLotterySettlements.get(lockKey) === run) {
      activeLotterySettlements.delete(lockKey);
    }
  }
};
