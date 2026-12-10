import AdminSetting from '../models/AdminSetting.js';
import TeenPattiBet from '../models/TeenPattiBet.js';
import TeenPattiRound from '../models/TeenPattiRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getCurrentRound, placeBet as enginePlaceBet } from '../services/teenPattiEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const current = await getCurrentRound();
  const setting = await AdminSetting.getCurrent();
  const recent = await TeenPattiRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(20);
  const last = recent[0] || null;

  let balance = 0;
  let myActiveBets = [];
  let latestWin = null;
  const betsSummary = {
    player_a: 0,
    player_b: 0,
    tie: 0,
    pair_plus_a: 0,
    pair_plus_b: 0,
  };

  const allRoundBets = await TeenPattiBet.find({ roundId: current.round_id }).select('betType betAmount');
  for (const rb of allRoundBets) {
    if (rb.betType in betsSummary) {
      betsSummary[rb.betType] += Number(rb.betAmount || 0);
    }
  }

  if (req.user) {
    balance = Number(req.user.balance);
    const active = await TeenPattiBet.find({ user: req.user._id, roundId: current.round_id });
    myActiveBets = active.map((b) => ({
      id: String(b._id),
      bet_type: b.betType,
      amount: b.betAmount,
      bet_amount: b.betAmount,
      odds: b.odds,
      status: b.status,
    }));

    if (last) {
      const won = await TeenPattiBet.find({ user: req.user._id, roundId: last.roundId, status: 'won' });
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
    min_bet: Number(setting.teenPattiMinBet ?? 5),
    max_bet: Number(setting.teenPattiMaxBet ?? 25000),
    odds: {
      player: Number(setting.teenPattiOddsPlayer ?? 1.95),
      tie: Number(setting.teenPattiOddsTie ?? 9.0),
    },
    bets_summary: betsSummary,
    last_round: last
      ? {
          round_id: last.roundId,
          winner: last.winner,
          player_a_cards: last.playerACards,
          player_b_cards: last.playerBCards,
          player_a_rank_title: last.playerARankTitle,
          player_b_rank_title: last.playerBRankTitle,
        }
      : null,
    roadmap: recent.map((r) => ({ round_id: r.roundId, winner: r.winner })),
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
  const history = await TeenPattiRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(50);
  res.json({
    success: true,
    history: history.map((r) => ({
      round_id: r.roundId,
      winner: r.winner,
      player_a_cards: r.playerACards,
      player_b_cards: r.playerBCards,
      player_a_rank_title: r.playerARankTitle,
      player_b_rank_title: r.playerBRankTitle,
      created_at: r.createdAt,
    })),
  });
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.status(401).json({ success: false, bets: [] });
  const bets = await TeenPattiBet.find({ user: req.user._id }).sort({ _id: -1 }).limit(30);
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
