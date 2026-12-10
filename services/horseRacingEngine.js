import crypto from 'crypto';
import AdminSetting from '../models/AdminSetting.js';
import HorseRaceBet from '../models/HorseRaceBet.js';
import HorseRaceRound from '../models/HorseRaceRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { calculatePayout } from './gamePayoutService.js';
import { shouldHouseWin } from './houseProfitService.js';
import { crc32, getIstParts, istMidnightUtc, round2 } from '../utils/istTime.js';

export const RACING_COUNTDOWN = 15;

const BASE_HORSES = [
  { id: 1, name: 'Thunder Bolt', jockey: 'R. Hughes', silk_color: '#EF4444', coat_color: '#7c2d12', coat_name: 'Chestnut Bay', rating: 96, base_odds: 2.6, form: '1-2-1', weight: '56kg' },
  { id: 2, name: 'Golden Mane', jockey: 'L. Dettori', silk_color: '#F59E0B', coat_color: '#92400e', coat_name: 'Golden Chestnut', rating: 92, base_odds: 3.4, form: '2-1-3', weight: '55kg' },
  { id: 3, name: 'Shadow Runner', jockey: 'M. Kinane', silk_color: '#3B82F6', coat_color: '#1e293b', coat_name: 'Dark Black', rating: 88, base_odds: 4.5, form: '3-2-2', weight: '54kg' },
  { id: 4, name: 'Desert King', jockey: 'S. De Sousa', silk_color: '#10B981', coat_color: '#b45309', coat_name: 'Sandy Sorrel', rating: 84, base_odds: 6.0, form: '1-4-3', weight: '53kg' },
  { id: 5, name: 'Silver Blaze', jockey: 'K. Fallon', silk_color: '#8B5CF6', coat_color: '#64748b', coat_name: 'Dapple Grey', rating: 80, base_odds: 8.5, form: '4-3-2', weight: '52kg' },
  { id: 6, name: 'Royal Challenger', jockey: 'P. Dobbs', silk_color: '#EC4899', coat_color: '#451a03', coat_name: 'Mahogany Brown', rating: 76, base_odds: 12.0, form: '5-2-4', weight: '51kg' },
];

export const getHorsesRoster = (seed) => {
  const hash = crc32(String(seed));
  return BASE_HORSES.map((h, index) => {
    const nibble = (hash >>> (index * 4)) & 0xf;
    const factor = 1.0 + (nibble - 7.5) * 0.015;
    const winOdds = round2(Math.max(1.8, h.base_odds * factor));
    const placeOdds = round2(Math.max(1.2, 1.0 + (winOdds - 1.0) * 0.4));
    const showOdds = round2(Math.max(1.1, 1.0 + (winOdds - 1.0) * 0.2));
    return {
      ...h,
      gate: h.id,
      win_odds: winOdds,
      place_odds: placeOdds,
      show_odds: showOdds,
    };
  });
};

const pickWeightedHorse = (horses) => {
  const weights = horses.map((h) => Math.max(10, Math.round(1000 / h.win_odds)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < horses.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return horses[i].id;
  }
  return horses[0].id;
};

const simulateRaceWaypoints = (horses, firstId, secondId, thirdId) => {
  const others = horses
    .filter((h) => ![firstId, secondId, thirdId].includes(h.id))
    .map((h) => h.id)
    .sort(() => Math.random() - 0.5);

  const order = [firstId, secondId, thirdId, ...others];
  const finalPos = {
    [order[0]]: 100.0,
    [order[1]]: 98.4,
    [order[2]]: 96.8,
    [order[3]]: 91.0,
    [order[4]]: 88.0,
    [order[5]]: 85.0,
  };

  const waypoints = {};
  for (const h of horses) {
    const end = finalPos[h.id];
    const jitter = () => (Math.random() - 0.5) * 6;
    waypoints[h.id] = [
      round2(18 + jitter()),
      round2(38 + jitter()),
      round2(60 + jitter()),
      round2(80 + jitter() * 0.5),
      end,
    ];
  }
  return waypoints;
};

const determineLeastLiabilityWinner = async (roundId, horses) => {
  const bets = await HorseRaceBet.find({ roundId, status: 'pending' });
  const liability = {};
  for (const h of horses) {
    let payout = 0;
    for (const b of bets) {
      if (b.horseId === h.id) {
        payout += Number(b.betAmount) * Number(b.odds);
      }
    }
    liability[h.id] = round2(payout);
  }
  const minVal = Math.min(...Object.values(liability));
  const tied = horses.filter((h) => Math.abs(liability[h.id] - minVal) < 0.01);
  return tied[Math.floor(Math.random() * tied.length)].id;
};

export const determineRoundPodium = async (round) => {
  if (round.winnerHorseId) return round;

  const setting = await AdminSetting.getCurrent();
  const horses = round.horsesData?.length ? round.horsesData : getHorsesRoster(round.roundId);
  const pendingBets = await HorseRaceBet.find({ roundId: round.roundId, status: 'pending' });

  let firstId;
  let isManual = Boolean(round.isManual);
  let manualWinnerId = round.manualWinnerId ?? null;
  if (round.isManual && round.manualWinnerId) {
    firstId = Number(round.manualWinnerId);
  } else if (setting.horseRacingManualWinner) {
    firstId = Number(setting.horseRacingManualWinner);
    isManual = true;
    manualWinnerId = firstId;
  } else if (
    setting.horseRacingControlMode === 'admin_profit' ||
    (pendingBets.length > 0 && (await shouldHouseWin(setting)))
  ) {
    firstId = await determineLeastLiabilityWinner(round.roundId, horses);
  } else {
    firstId = pickWeightedHorse(horses);
  }

  const remaining1 = horses.filter((h) => h.id !== firstId);
  const secondId = pickWeightedHorse(remaining1);
  const remaining2 = remaining1.filter((h) => h.id !== secondId);
  const thirdId = pickWeightedHorse(remaining2);
  const raceWaypoints = simulateRaceWaypoints(horses, firstId, secondId, thirdId);

  const locked = await HorseRaceRound.findOneAndUpdate(
    { _id: round._id, winnerHorseId: null },
    {
      $set: {
        horsesData: horses,
        winnerHorseId: firstId,
        secondHorseId: secondId,
        thirdHorseId: thirdId,
        raceWaypoints,
        isManual,
        manualWinnerId,
      },
    },
    { new: true }
  );
  return locked || HorseRaceRound.findById(round._id);
};

export const settleRound = async (round) => {
  const claimed = await HorseRaceRound.findOneAndUpdate(
    { _id: round._id, status: { $in: ['betting', 'racing'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return HorseRaceRound.findById(round._id);

  const resolvedRound = await determineRoundPodium(claimed);
  const pendingBets = await HorseRaceBet.find({ roundId: resolvedRound.roundId, status: 'pending' });
  let totalPayout = 0;

  for (const bet of pendingBets) {
    let won = false;
    if (bet.betType === 'win') won = bet.horseId === resolvedRound.winnerHorseId;
    else if (bet.betType === 'place') {
      won = [resolvedRound.winnerHorseId, resolvedRound.secondHorseId].includes(bet.horseId);
    } else if (bet.betType === 'show') {
      won = [resolvedRound.winnerHorseId, resolvedRound.secondHorseId, resolvedRound.thirdHorseId].includes(bet.horseId);
    }

    if (won) {
      const payout = await calculatePayout(bet.betAmount, bet.odds);
      const lockedBet = await HorseRaceBet.findOneAndUpdate(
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
          notes: `Horse Racing win ₹${payout.playerPayout} (${lockedBet.horseName}) on #${resolvedRound.roundId}`,
        });
      }
    } else {
      await HorseRaceBet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0 } }
      );
    }
  }

  resolvedRound.totalPayoutAmount = round2(totalPayout);
  resolvedRound.status = 'completed';
  await resolvedRound.save();

  const setting = await AdminSetting.getCurrent();
  if (resolvedRound.isManual && setting.horseRacingManualWinner !== null) {
    setting.horseRacingManualWinner = null;
    setting.horseRacingControlMode = 'fair';
    await setting.save();
  }

  return resolvedRound;
};

export const getCurrentRound = async () => {
  const setting = await AdminSetting.getCurrent();
  const duration = Math.max(30, Number(setting.horseRacingRoundDuration || 60));
  const now = new Date();
  const { ymd, dateStr, secondsSinceMidnight } = getIstParts(now);

  const slotIndex = Math.floor(secondsSinceMidnight / duration) + 1;
  const roundId = `HR${ymd}${String(slotIndex).padStart(5, '0')}`;
  const midnight = istMidnightUtc(dateStr);
  const startTime = new Date(midnight.getTime() + (slotIndex - 1) * duration * 1000);
  const endTime = new Date(startTime.getTime() + duration * 1000);
  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= RACING_COUNTDOWN;

  const expired = await HorseRaceRound.find({
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const r of expired) {
    await settleRound(r);
  }

  let round = await HorseRaceRound.findOne({ roundId });
  if (!round) {
    const horsesData = getHorsesRoster(roundId);
    const seedHash = crypto.createHash('sha256').update(`${roundId}:${env.jwtSecret}`).digest('hex');
    round = await HorseRaceRound.create({
      roundId,
      startTime,
      endTime,
      horsesData,
      seedHash,
      status: isLocked ? 'racing' : 'betting',
    });
  }

  if (isLocked && round.status !== 'completed') {
    await determineRoundPodium(round);
    if (round.status !== 'racing') {
      round.status = 'racing';
      await round.save();
    }
  }

  return {
    roundModel: round,
    round_id: roundId,
    duration,
    remaining_seconds: remainingSeconds,
    racing_countdown: RACING_COUNTDOWN,
    is_locked: isLocked,
    status: isLocked ? 'racing' : 'betting',
  };
};

export const placeBets = async (user, betsInput) => {
  if (!Array.isArray(betsInput) || betsInput.length === 0) {
    return { success: false, message: 'At least one race bet is required.' };
  }

  const current = await getCurrentRound();
  if (current.is_locked) {
    return { success: false, message: 'Race has started! Betting is locked.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.horseRacingMinBet ?? 10);
  const maxBet = Number(setting.horseRacingMaxBet ?? 25000);
  const horses = current.roundModel.horsesData;

  let totalStake = 0;
  const prepared = [];

  for (const b of betsInput) {
    const horseId = Number(b.horse_id);
    const betType = String(b.bet_type || 'win').toLowerCase();
    const amount = round2(b.amount);

    const horse = horses.find((h) => h.id === horseId);
    if (!horse) return { success: false, message: 'Invalid horse selected.' };
    if (!['win', 'place', 'show'].includes(betType)) {
      return { success: false, message: 'Invalid bet type.' };
    }
    if (!Number.isFinite(amount) || amount < minBet || amount > maxBet) {
      return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
    }

    const odds = Number(horse[`${betType}_odds`]);
    totalStake = round2(totalStake + amount);
    prepared.push({
      horseId: horse.id,
      horseName: horse.name,
      betType,
      betAmount: amount,
      odds,
    });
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
    notes: `Horse Racing ${prepared.length} bet(s) ₹${totalStake} on #${current.round_id}`,
  });

  const created = await HorseRaceBet.insertMany(
    prepared.map((p) => ({
      user: updatedUser._id,
      roundId: current.round_id,
      ...p,
    }))
  );

  await HorseRaceRound.updateOne(
    { roundId: current.round_id },
    { $inc: { totalBetsCount: prepared.length, totalBetAmount: totalStake } }
  );

  return {
    success: true,
    message: `${prepared.length} race bet(s) placed!`,
    new_balance: balanceAfter,
    total_stake: totalStake,
    round_id: current.round_id,
    bets: created.map((c) => ({
      id: String(c._id),
      horse_id: c.horseId,
      horse_name: c.horseName,
      bet_type: c.betType,
      bet_amount: c.betAmount,
      odds: c.odds,
      status: c.status,
    })),
  };
};
