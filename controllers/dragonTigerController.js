import AdminSetting from '../models/AdminSetting.js';
import DragonTigerBet from '../models/DragonTigerBet.js';
import DragonTigerRound from '../models/DragonTigerRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getCurrentRound, placeBet as enginePlaceBet } from '../services/dragonTigerEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const current = await getCurrentRound();
  const setting = await AdminSetting.getCurrent();
  const recent = await DragonTigerRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(50);
  const last = recent[0] || null;

  let balance = 0;
  let myActiveBets = [];
  let latestWin = null;

  if (req.user) {
    balance = Number(req.user.balance);
    const active = await DragonTigerBet.find({ user: req.user._id, roundId: current.round_id });
    myActiveBets = active.map((b) => ({
      id: String(b._id),
      bet_type: b.betType,
      amount: b.betAmount,
      odds: b.odds,
      status: b.status,
    }));

    if (last) {
      const won = await DragonTigerBet.find({
        user: req.user._id,
        roundId: last.roundId,
        status: { $in: ['won', 'refunded'] },
      });
      if (won.length > 0) {
        const totalWon = won.reduce((s, b) => s + Number(b.winAmount || 0), 0);
        latestWin = {
          round_id: last.roundId,
          win_amount: totalWon,
          total_won: totalWon,
          message: `You won ₹${totalWon.toFixed(2)} on Round #${last.roundId}!`,
        };
      }
    }
  }

  res.json({
    success: true,
    round_id: current.round_id,
    duration: current.duration,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    status: current.status,
    min_bet: Number(setting.dragonTigerMinBet ?? 5),
    max_bet: Number(setting.dragonTigerMaxBet ?? 25000),
    odds: {
      main: Number(setting.dragonTigerOddsMain ?? 1.95),
      tie: Number(setting.dragonTigerOddsTie ?? 9.0),
      suited_tie: Number(setting.dragonTigerOddsSuitedTie ?? 50.0),
    },
    last_round: last
      ? {
          round_id: last.roundId,
          winner: last.winner,
          dragon_card: last.dragonCard,
          tiger_card: last.tigerCard,
        }
      : null,
    roadmap: recent.map((r) => ({
      round_id: r.roundId,
      winner: r.winner,
      d_rank: r.dragonCard?.rank,
      t_rank: r.tigerCard?.rank,
      d_suit: r.dragonCard?.suit,
      t_suit: r.tigerCard?.suit,
    })),
    my_active_bets: myActiveBets,
    balance,
    latest_win: latestWin,
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const result = await enginePlaceBet(req.user, req.body.bet_type, Number(req.body.amount));
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const getHistory = asyncHandler(async (req, res) => {
  const history = await DragonTigerRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(50);
  res.json({
    success: true,
    history: history.map((r) => ({
      round_id: r.roundId,
      winner: r.winner,
      dragon_card: r.dragonCard,
      tiger_card: r.tigerCard,
      created_at: r.createdAt,
    })),
  });
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.status(401).json({ success: false, bets: [] });
  const bets = await DragonTigerBet.find({ user: req.user._id }).sort({ _id: -1 }).limit(30);
  return res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      bet_type: b.betType,
      bet_amount: b.betAmount,
      odds: b.odds,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
    balance: Number(req.user.balance),
  });
});
