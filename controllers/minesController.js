import AdminSetting from '../models/AdminSetting.js';
import MinesGame from '../models/MinesGame.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  executeCashout,
  formatPublicGame,
  getMultiplierLadder,
  revealTile as engineReveal,
  startGame as engineStart,
} from '../services/minesEngine.js';

export const getStatus = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  let activeGame = null;
  let balance = 0;

  if (req.user) {
    balance = Number(req.user.balance);
    const g = await MinesGame.findOne({ user: req.user._id, status: 'active' });
    if (g) activeGame = formatPublicGame(g, false);
  }

  res.json({
    success: true,
    balance,
    active_game: activeGame,
    min_bet: Number(setting.minesMinBet ?? 1),
    max_bet: Number(setting.minesMaxBet ?? 25000),
  });
});

export const getLadder = asyncHandler(async (req, res) => {
  const minesCount = Math.min(24, Math.max(3, Number(req.query.mines || 3)));
  const setting = await AdminSetting.getCurrent();
  const ladder = getMultiplierLadder(minesCount, Number(setting.minesHouseEdge ?? 3));
  res.json({
    success: true,
    mines_count: minesCount,
    safe_count: 25 - minesCount,
    ladder,
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  if (!req.user) return res.json({ success: true, history: [] });
  const games = await MinesGame.find({ user: req.user._id, status: { $ne: 'active' } })
    .sort({ _id: -1 })
    .limit(30);

  return res.json({
    success: true,
    history: games.map((g) => ({
      id: String(g._id),
      game_id: g.gameId,
      bet_amount: g.betAmount,
      mines_count: g.minesCount,
      steps_cleared: g.currentStep,
      multiplier: g.currentMultiplier,
      win_amount: g.winAmount,
      status: g.status,
      created_at: g.createdAt,
    })),
  });
});

export const startGame = asyncHandler(async (req, res) => {
  const result = await engineStart(req.user, Number(req.body.amount), Number(req.body.mines_count || 3));
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const revealTile = asyncHandler(async (req, res) => {
  const result = await engineReveal(req.user, Number(req.body.tile_index));
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const cashOut = asyncHandler(async (req, res) => {
  const game = await MinesGame.findOne({ user: req.user._id, status: 'active' });
  if (!game) return res.status(422).json({ success: false, message: 'No active game found.' });
  if (game.currentStep < 1) {
    return res.status(422).json({ success: false, message: 'Reveal at least 1 safe tile before cashout.' });
  }
  const result = await executeCashout(game, false);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});
