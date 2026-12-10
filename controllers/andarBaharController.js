import AdminSetting from '../models/AdminSetting.js';
import AndarBaharBet from '../models/AndarBaharBet.js';
import AndarBaharRound from '../models/AndarBaharRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getCurrentRound, getMultipliers, placeBet as enginePlaceBet } from '../services/andarBaharEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const current = await getCurrentRound();
  const round = current.roundModel;
  const setting = await AdminSetting.getCurrent();
  const reveal = current.is_locked || round.status === 'dealing' || round.status === 'completed';

  const recent = await AndarBaharRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(15);

  let balance = 0;
  let myActiveBets = [];
  let latestWin = null;

  if (req.user) {
    balance = Number(req.user.balance);
    const active = await AndarBaharBet.find({ user: req.user._id, roundId: current.round_id });
    myActiveBets = active.map((b) => ({
      id: String(b._id),
      bet_type: b.betType,
      bet_selection: b.betSelection,
      amount: b.amount,
      status: b.status,
    }));

    if (recent[0]) {
      const won = await AndarBaharBet.find({
        user: req.user._id,
        roundId: recent[0].roundId,
        status: 'won',
      });
      if (won.length > 0) {
        latestWin = {
          round_id: recent[0].roundId,
          win_amount: won.reduce((s, b) => s + Number(b.winAmount || 0), 0),
        };
      }
    }
  }

  res.json({
    success: true,
    round_id: current.round_id,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    status: current.status,
    joker_card: round.jokerCard,
    dealt_cards: reveal ? round.dealtCards : [],
    winning_side: reveal ? round.winningSide : null,
    winning_card: reveal ? round.winningCard : null,
    total_cards_dealt: reveal ? round.totalCardsDealt : 0,
    balance,
    my_active_bets: myActiveBets,
    recent_history: recent.map((r) => ({
      round_id: r.roundId,
      winning_side: r.winningSide,
      total_cards_dealt: r.totalCardsDealt,
      joker_card: r.jokerCard,
    })),
    latest_win: latestWin,
    multipliers: getMultipliers(setting),
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const { bet_type: betType, bet_selection: betSelection, amount } = req.body;
  const result = await enginePlaceBet(req.user, betType || 'main', betSelection, Number(amount));
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.status(401).json({ success: false, bets: [] });
  const bets = await AndarBaharBet.find({ user: req.user._id }).sort({ _id: -1 }).limit(30);
  const totalWagered = bets.reduce((s, b) => s + Number(b.amount), 0);
  const totalWon = bets.reduce((s, b) => s + Number(b.winAmount || 0), 0);
  return res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      bet_type: b.betType,
      bet_selection: b.betSelection,
      amount: b.amount,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
    stats: {
      total_bets: bets.length,
      total_wagered: totalWagered,
      total_won: totalWon,
      net_profit: totalWon - totalWagered,
    },
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  const rounds = await AndarBaharRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30);
  res.json({
    success: true,
    rounds: rounds.map((r) => ({
      round_id: r.roundId,
      joker_card: r.jokerCard,
      winning_side: r.winningSide,
      winning_card: Array.isArray(r.dealtCards) && r.dealtCards.length ? r.dealtCards[r.dealtCards.length - 1] : r.jokerCard,
      total_cards_dealt: r.totalCardsDealt,
      created_at: r.createdAt,
    })),
  });
});
