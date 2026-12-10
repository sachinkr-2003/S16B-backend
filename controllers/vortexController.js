import AdminSetting from '../models/AdminSetting.js';
import VortexGame from '../models/VortexGame.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  executeCashout,
  formatVortexGame,
  getRingsConfig,
  partCashout as enginePartCashout,
  spin as engineSpin,
  startGame as engineStart,
} from '../services/vortexEngine.js';

export const getStatus = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  let activeGame = null;
  let balance = 0;

  if (req.user) {
    balance = Number(req.user.balance);
    const g = await VortexGame.findOne({ user: req.user._id, status: 'active' });
    if (g) activeGame = formatVortexGame(g);
  }

  res.json({
    success: true,
    balance,
    active_game: activeGame,
    min_bet: Number(setting.vortexMinBet ?? 1),
    max_bet: Number(setting.vortexMaxBet ?? 25000),
    rings_config: getRingsConfig(),
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  if (!req.user) return res.json({ success: true, history: [] });
  const games = await VortexGame.find({ user: req.user._id, status: { $ne: 'active' } })
    .sort({ _id: -1 })
    .limit(30);

  return res.json({
    success: true,
    history: games.map((g) => ({
      id: String(g._id),
      game_id: g.gameId,
      bet_amount: g.betAmount,
      ring_reached: g.currentRing,
      multiplier: g.currentMultiplier,
      win_amount: g.winAmount,
      status: g.status,
      created_at: g.createdAt,
    })),
  });
});

export const startGame = asyncHandler(async (req, res) => {
  const result = await engineStart(req.user, Number(req.body.amount));
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const spin = asyncHandler(async (req, res) => {
  const result = await engineSpin(req.user);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const partCashout = asyncHandler(async (req, res) => {
  const result = await enginePartCashout(req.user);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});

export const cashOut = asyncHandler(async (req, res) => {
  const game = await VortexGame.findOne({ user: req.user._id, status: 'active' });
  if (!game) return res.status(422).json({ success: false, message: 'No active Vortex session.' });
  if (!game.spinHistory || game.spinHistory.length === 0) {
    return res.status(422).json({ success: false, message: 'Spin at least once before cashing out.' });
  }
  const result = await executeCashout(game, false);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});
