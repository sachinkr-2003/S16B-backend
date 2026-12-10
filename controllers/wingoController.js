import AdminSetting from '../models/AdminSetting.js';
import WingoBet from '../models/WingoBet.js';
import WingoPeriod from '../models/WingoPeriod.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getRoundPlayersCount } from '../utils/roundCrowd.js';
import { getCurrentPeriod, placeBet as enginePlaceBet } from '../services/wingoEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const gameType = ['30s', '1m', '3m', '5m'].includes(req.query.type) ? req.query.type : '30s';
  const current = await getCurrentPeriod(gameType);
  const setting = await AdminSetting.getCurrent();

  const recentHistory = await WingoPeriod.find({ gameType, status: 'completed' })
    .sort({ _id: -1 })
    .limit(15)
    .select('periodId winningNumber winningColor winningSize');

  let balance = 0;
  let myActiveBets = [];
  let latestWin = null;

  if (req.user) {
    balance = Number(req.user.balance);
    const bets = await WingoBet.find({ user: req.user._id, periodId: current.period_id });
    myActiveBets = bets.map((b) => ({
      id: String(b._id),
      bet_type: b.betType,
      bet_selection: b.betSelection,
      amount: b.amount,
      status: b.status,
    }));

    const prev = recentHistory[0];
    if (prev) {
      const won = await WingoBet.find({
        user: req.user._id,
        periodId: prev.periodId,
        status: 'won',
      });
      if (won.length > 0) {
        latestWin = {
          period_id: prev.periodId,
          win_amount: won.reduce((s, b) => s + Number(b.winAmount || 0), 0),
        };
      }
    }
  }

  res.json({
    success: true,
    game_type: gameType,
    period_id: current.period_id,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    min_bet: Number(setting.wingoMinBet ?? 1),
    max_bet: Number(setting.wingoMaxBet ?? 50000),
    recent_history: recentHistory.map((h) => ({
      period_id: h.periodId,
      winning_number: h.winningNumber,
      winning_color: h.winningColor,
      winning_size: h.winningSize,
    })),
    balance,
    my_active_bets: myActiveBets,
    latest_win: latestWin,
    round_players_count: getRoundPlayersCount(`wingo_${gameType}`, current.period_id, myActiveBets.length),
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  const gameType = ['30s', '1m', '3m', '5m'].includes(req.query.type) ? req.query.type : '30s';
  const periods = await WingoPeriod.find({ gameType, status: 'completed' })
    .sort({ _id: -1 })
    .limit(30);

  res.json({
    success: true,
    data: periods.map((h) => ({
      id: String(h._id),
      period_id: h.periodId,
      winning_number: h.winningNumber,
      winning_color: h.winningColor,
      winning_size: h.winningSize,
      created_at: h.createdAt,
    })),
  });
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.json({ success: true, data: [] });
  const gameType = ['30s', '1m', '3m', '5m'].includes(req.query.type) ? req.query.type : null;
  const filter = { user: req.user._id };
  if (gameType) filter.gameType = gameType;

  const bets = await WingoBet.find(filter).sort({ _id: -1 }).limit(30);
  return res.json({
    success: true,
    data: bets.map((b) => ({
      id: String(b._id),
      period_id: b.periodId,
      game_type: b.gameType,
      bet_type: b.betType,
      bet_selection: b.betSelection,
      amount: b.amount,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const { game_type: gameType, bet_type: betType, bet_selection: betSelection, unit_price: unitPrice, multiplier } =
    req.body;
  const resolvedType = gameType ? String(gameType).trim() : '30s';
  if (!['30s', '1m', '3m', '5m'].includes(resolvedType)) {
    return res.status(422).json({ success: false, message: 'Invalid WinGo game type.' });
  }
  const normalizedSelection =
    String(betType || '').toLowerCase() === 'combination'
      ? String(betSelection || '').toLowerCase().trim().replace(/[\s-]+/g, '_')
      : betSelection;
  const unit = Number(unitPrice ?? 10);
  const mult = Number(multiplier ?? 1);
  if (!Number.isFinite(unit) || unit <= 0 || !Number.isInteger(mult) || mult < 1) {
    return res.status(422).json({ success: false, message: 'Invalid bet unit price or multiplier.' });
  }
  const result = await enginePlaceBet(
    req.user,
    resolvedType,
    betType,
    normalizedSelection,
    unit,
    mult
  );
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});
