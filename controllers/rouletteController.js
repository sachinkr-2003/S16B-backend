import AdminSetting from '../models/AdminSetting.js';
import RouletteBet from '../models/RouletteBet.js';
import RouletteRound from '../models/RouletteRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getCurrentRound, placeBets as enginePlaceBets } from '../services/rouletteEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const current = await getCurrentRound();
  const round = current.roundModel;
  const setting = await AdminSetting.getCurrent();
  const history = await RouletteRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(20);
  const last = history.find((h) => h.roundId !== current.round_id) || history[0] || null;

  let balance = 0;
  let myBets = [];
  if (req.user) {
    balance = Number(req.user.balance);
    const active = await RouletteBet.find({ user: req.user._id, roundId: current.round_id });
    myBets = active.map((b) => ({
      id: String(b._id),
      bet_type: b.betType,
      bet_value: b.betValue,
      bet_amount: b.betAmount,
      odds: b.odds,
      win_amount: b.winAmount,
      status: b.status,
    }));
  }

  const revealWinning = current.is_locked && round.winningNumber !== null;

  res.json({
    success: true,
    round_id: current.round_id,
    status: current.status,
    phase: current.phase,
    remaining_seconds: current.remaining_seconds,
    betting_seconds: current.betting_seconds,
    spinning_seconds: current.spinning_seconds,
    result_seconds: current.result_seconds,
    betting_duration: current.betting_duration,
    spin_duration: current.spin_duration,
    result_duration: current.result_duration,
    is_locked: current.is_locked,
    duration: current.duration,
    seed_hash: round.seedHash,
    min_bet: Number(setting.rouletteMinBet ?? 10),
    max_bet: Number(setting.rouletteMaxBet ?? 25000),
    red_multiplier: Number(setting.rouletteRedMultiplier ?? 5.0),
    black_multiplier: Number(setting.rouletteBlackMultiplier ?? 7.0),
    current_winning: revealWinning
      ? {
          round_id: round.roundId,
          winning_number: round.winningNumber,
          winning_color: round.winningColor,
          wheel_index: round.wheelIndex,
          angle: round.angle,
        }
      : null,
    last_round: last
      ? {
          round_id: last.roundId,
          winning_number: last.winningNumber,
          winning_color: last.winningColor,
        }
      : null,
    history: history.map((h) => ({
      round_id: h.roundId,
      winning_number: h.winningNumber,
      winning_color: h.winningColor,
    })),
    my_bets: myBets,
    balance,
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const betsInput = Array.isArray(req.body.bets) ? req.body.bets : [];
  if (!betsInput.length) {
    return res.status(422).json({ success: false, message: 'Please place at least one chip on the table.' });
  }
  const result = await enginePlaceBets(req.user, betsInput);
  return res.json(result);
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.json({ success: true, bets: [] });
  const bets = await RouletteBet.find({ user: req.user._id }).sort({ _id: -1 }).limit(30);
  return res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      bet_type: b.betType,
      bet_value: b.betValue,
      bet_amount: b.betAmount,
      odds: b.odds,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  const history = await RouletteRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30);
  res.json({
    success: true,
    history: history.map((h) => ({
      round_id: h.roundId,
      winning_number: h.winningNumber,
      winning_color: h.winningColor,
      created_at: h.createdAt,
    })),
  });
});
