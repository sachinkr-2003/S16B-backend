import AdminSetting from '../models/AdminSetting.js';
import HorseRaceBet from '../models/HorseRaceBet.js';
import HorseRaceRound from '../models/HorseRaceRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getCurrentRound, placeBets as enginePlaceBets } from '../services/horseRacingEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const current = await getCurrentRound();
  const round = current.roundModel;
  const setting = await AdminSetting.getCurrent();
  const history = await HorseRaceRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(50);
  const last = history.find((h) => h.roundId !== current.round_id) || history[0] || null;
  const gateWins = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const h of history) {
    if (h.winnerHorseId >= 1 && h.winnerHorseId <= 6) gateWins[h.winnerHorseId] += 1;
  }
  const totalRaces = history.length || 1;
  const gateStats = [1, 2, 3, 4, 5, 6].map((g) => ({
    gate: g,
    wins: gateWins[g],
    win_rate: Math.round((gateWins[g] / totalRaces) * 100),
  }));

  let balance = 0;
  let myBets = [];
  if (req.user) {
    balance = Number(req.user.balance);
    const active = await HorseRaceBet.find({ user: req.user._id, roundId: current.round_id });
    myBets = active.map((b) => ({
      id: String(b._id),
      horse_id: b.horseId,
      horse_name: b.horseName,
      bet_type: b.betType,
      bet_amount: b.betAmount,
      odds: b.odds,
      win_amount: b.winAmount,
      status: b.status,
    }));
  }

  res.json({
    success: true,
    round_id: current.round_id,
    status: current.status,
    remaining_seconds: current.remaining_seconds,
    racing_countdown: current.racing_countdown,
    is_locked: current.is_locked,
    duration: current.duration,
    seed_hash: round.seedHash,
    min_bet: Number(setting.horseRacingMinBet ?? 10),
    max_bet: Number(setting.horseRacingMaxBet ?? 25000),
    horses: round.horsesData,
    active_race: current.is_locked
      ? {
          round_id: round.roundId,
          winner_horse_id: round.winnerHorseId,
          second_horse_id: round.secondHorseId,
          third_horse_id: round.thirdHorseId,
          waypoints: round.raceWaypoints,
        }
      : null,
    last_round: last
      ? {
          round_id: last.roundId,
          winner_horse_id: last.winnerHorseId,
          second_horse_id: last.secondHorseId,
          third_horse_id: last.thirdHorseId,
        }
      : null,
    history: history.slice(0, 20).map((h) => ({
      round_id: h.roundId,
      winner_horse_id: h.winnerHorseId,
      second_horse_id: h.secondHorseId,
      third_horse_id: h.thirdHorseId,
      total_bets: Number(h.totalBetsCount || 0),
      total_pool: Number(h.totalBetAmount || 0),
      total_payout: Number(h.totalPayoutAmount || 0),
      created_at: h.createdAt,
      horses_data: h.horsesData,
    })),
    gate_stats: gateStats,
    my_bets: myBets,
    balance,
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  let betsInput = req.body.bets;
  if (!Array.isArray(betsInput)) {
    if (req.body.horse_id && req.body.amount) {
      betsInput = [
        {
          horse_id: req.body.horse_id,
          bet_type: req.body.bet_type || 'win',
          amount: req.body.amount,
        },
      ];
    } else {
      betsInput = [];
    }
  }
  if (!betsInput.length) {
    return res.status(422).json({ success: false, message: 'Please select at least one horse bet.' });
  }
  const result = await enginePlaceBets(req.user, betsInput);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.json({ success: true, bets: [] });
  const bets = await HorseRaceBet.find({ user: req.user._id }).sort({ _id: -1 }).limit(30);
  return res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      horse_id: b.horseId,
      horse_name: b.horseName,
      bet_type: b.betType,
      bet_amount: b.betAmount,
      odds: b.odds,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  const history = await HorseRaceRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30);
  res.json({
    success: true,
    history: history.map((h) => ({
      round_id: h.roundId,
      winner_horse_id: h.winnerHorseId,
      second_horse_id: h.secondHorseId,
      third_horse_id: h.thirdHorseId,
      created_at: h.createdAt,
    })),
  });
});
