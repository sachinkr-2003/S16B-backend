import crypto from 'crypto';
import AdminSetting from '../models/AdminSetting.js';
import MinesGame from '../models/MinesGame.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { shouldHouseWin } from './houseProfitService.js';
import { round2 } from '../utils/istTime.js';

export const GRID_SIZE = 25;
export const MIN_MINES = 3;
export const MAX_MINES = 24;

export const calculateMultiplier = (minesCount, step, houseEdgePercent = 3.0) => {
  if (step <= 0) return 1.0;
  const safeTiles = GRID_SIZE - minesCount;
  if (step > safeTiles) return 1.0;

  let probability = 1.0;
  for (let i = 0; i < step; i += 1) {
    probability *= (safeTiles - i) / (GRID_SIZE - i);
  }
  const edge = Math.max(0, Math.min(25, Number(houseEdgePercent))) / 100;
  const mult = round2((1 / probability) * (1 - edge));
  return Math.max(1.01, mult);
};

export const getMultiplierLadder = (minesCount, houseEdgePercent = 3.0) => {
  const safeCount = GRID_SIZE - minesCount;
  const ladder = [];
  for (let step = 1; step <= safeCount; step += 1) {
    ladder.push({ step, multiplier: calculateMultiplier(minesCount, step, houseEdgePercent) });
  }
  return ladder;
};

export const executeCashout = async (game, isAutoWin = false) => {
  const setting = await AdminSetting.getCurrent();
  const grossWin = round2(Number(game.betAmount) * Number(game.currentMultiplier));
  const profit = Math.max(0, round2(grossWin - Number(game.betAmount)));
  const commPct = Number(setting.winCommissionPercent ?? 0);
  const commission = round2((profit * commPct) / 100);
  const netPayout = round2(grossWin - commission);

  const locked = await MinesGame.findOneAndUpdate(
    { _id: game._id, status: 'active' },
    {
      $set: {
        status: 'cashed_out',
        commissionAmount: commission,
        winAmount: netPayout,
        cashedOutAt: new Date(),
      },
    },
    { new: true }
  );
  if (!locked) return { success: false, message: 'Game already settled.' };

  const updatedUser = await User.findOneAndUpdate(
    { _id: locked.user },
    { $inc: { balance: netPayout } },
    { new: true }
  );

  if (updatedUser) {
    const balanceAfter = round2(updatedUser.balance);
    const balanceBefore = round2(balanceAfter - netPayout);
    await Transaction.create({
      user: updatedUser._id,
      type: 'bet_won',
      amount: netPayout,
      balanceBefore,
      balanceAfter,
      status: 'completed',
      notes: `Mines cashout ₹${netPayout} (${locked.currentMultiplier}x) on #${locked.gameId}`,
    });
  }

  return {
    success: true,
    hit_mine: false,
    status: 'cashed_out',
    is_auto_win: isAutoWin,
    message: isAutoWin
      ? `Board cleared! Won ₹${netPayout.toFixed(2)}`
      : `Cashed out ₹${netPayout.toFixed(2)} at ${locked.currentMultiplier}x!`,
    win_amount: netPayout,
    gross_win: grossWin,
    commission,
    new_balance: updatedUser ? round2(updatedUser.balance) : 0,
    game: formatPublicGame(locked, true),
  };
};

export const formatPublicGame = (game, revealMines = false) => ({
  id: String(game._id),
  game_id: game.gameId,
  bet_amount: Number(game.betAmount),
  mines_count: game.minesCount,
  safe_count: GRID_SIZE - Number(game.minesCount || 0),
  opened_tiles: game.openedTiles || [],
  current_step: game.currentStep,
  current_multiplier: Number(game.currentMultiplier),
  potential_win: round2(Number(game.betAmount) * Number(game.currentMultiplier)),
  win_amount: Number(game.winAmount || 0),
  is_jackpot_win: Boolean(game.isJackpotWin),
  jackpot_win_amount: Number(game.jackpotWinAmount || 0),
  status: game.status,
  seed_hash: game.seedHash,
  mine_positions: revealMines || game.status !== 'active' ? game.minePositions : null,
  server_seed: revealMines || game.status !== 'active' ? game.serverSeed : null,
  created_at: game.createdAt,
});

const activeMinesLocks = new Set();

export const startGame = async (user, amount, minesCount) => {
  const lockKey = String(user._id);
  if (activeMinesLocks.has(lockKey)) {
    return { success: false, message: 'Mines request already in progress.' };
  }
  activeMinesLocks.add(lockKey);

  try {
    const existing = await MinesGame.findOne({ user: user._id, status: 'active' });
    if (existing) {
      return { success: false, message: 'You already have an active Mines game.' };
    }

    const setting = await AdminSetting.getCurrent();
    const minBet = Number(setting.minesMinBet ?? 1);
    const maxBet = Number(setting.minesMaxBet ?? 25000);
    const stake = round2(amount);
    const mines = Number(minesCount);

    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
    }
    if (!Number.isInteger(mines) || mines < MIN_MINES || mines > MAX_MINES) {
      return { success: false, message: `Mines count must be between ${MIN_MINES} and ${MAX_MINES}.` };
    }

    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id, balance: { $gte: stake } },
      { $inc: { balance: -stake } },
      { new: true }
    );
    if (!updatedUser) {
      return { success: false, message: 'Insufficient wallet balance.' };
    }

    const balanceAfter = round2(updatedUser.balance);
    const balanceBefore = round2(balanceAfter + stake);
    const gameId = `MN${Date.now()}${Math.floor(10 + Math.random() * 89)}`;
    const serverSeed = crypto.randomBytes(32).toString('hex');
    const seedHash = crypto.createHash('sha256').update(`${serverSeed}:${gameId}:${env.jwtSecret}`).digest('hex');

    const indices = Array.from({ length: GRID_SIZE }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const minePositions = indices.slice(0, mines);

    let game;
    try {
      await Transaction.create({
        user: updatedUser._id,
        type: 'bet_placed',
        amount: stake,
        balanceBefore,
        balanceAfter,
        status: 'completed',
        notes: `Mines bet ₹${stake} (${mines} mines) on #${gameId}`,
      });

      game = await MinesGame.create({
        gameId,
        user: updatedUser._id,
        betAmount: stake,
        minesCount: mines,
        minePositions,
        serverSeed,
        seedHash,
      });
    } catch (err) {
      await User.updateOne({ _id: updatedUser._id }, { $inc: { balance: stake } }).catch(() => {});
      throw err;
    }

    return {
      success: true,
      message: 'Game started! Pick a safe tile.',
      new_balance: balanceAfter,
      game: formatPublicGame(game, false),
    };
  } finally {
    activeMinesLocks.delete(lockKey);
  }
};

export const revealTile = async (user, tileIndex) => {
  const idx = Number(tileIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= GRID_SIZE) {
    return { success: false, message: 'Invalid tile index.' };
  }

  const lockKey = String(user._id);
  if (activeMinesLocks.has(lockKey)) {
    return { success: false, message: 'Tile reveal already in progress.' };
  }
  activeMinesLocks.add(lockKey);

  try {
    const game = await MinesGame.findOne({ user: user._id, status: 'active' });
    if (!game) {
      return { success: false, message: 'No active Mines game found.' };
    }
    if (game.openedTiles.includes(idx)) {
      return { success: false, message: 'Tile already opened.' };
    }

    const setting = await AdminSetting.getCurrent();
    const houseEdge = Number(setting.minesHouseEdge ?? 3.0);
    let hitMine = game.minePositions.includes(idx);
    let nextMinePositions = [...game.minePositions];

    if (!hitMine && setting.minesControlMode !== 'fair') {
      const nextStep = game.currentStep + 1;
      const nextMult = calculateMultiplier(game.minesCount, nextStep, houseEdge);
      let forceBlast = false;

      if (setting.minesControlMode === 'step_limit' && setting.minesForceBlastStep > 0) {
        if (nextStep > setting.minesForceBlastStep) forceBlast = true;
      } else {
        if (setting.minesMaxWinMultiplier > 0 && nextMult >= setting.minesMaxWinMultiplier) {
          forceBlast = true;
        } else if (await shouldHouseWin(setting)) {
          forceBlast = true;
        }
      }

      if (forceBlast) {
        const unopenedMines = nextMinePositions.filter((m) => !game.openedTiles.includes(m));
        if (unopenedMines.length > 0) {
          const swapMine = unopenedMines[0];
          nextMinePositions = nextMinePositions.map((m) => (m === swapMine ? idx : m));
          hitMine = true;
        }
      }
    }

    if (hitMine) {
      const exploded = await MinesGame.findOneAndUpdate(
        { _id: game._id, status: 'active', currentStep: game.currentStep, openedTiles: { $ne: idx } },
        {
          $set: {
            minePositions: nextMinePositions,
            status: 'exploded',
            winAmount: 0,
          },
          $push: { openedTiles: idx },
        },
        { new: true }
      );
      if (!exploded) {
        return { success: false, message: 'Tile already processed or game settled.' };
      }
      return {
        success: true,
        hit_mine: true,
        status: 'exploded',
        message: 'BOOM! You hit a mine.',
        tile_index: idx,
        game: formatPublicGame(exploded, true),
      };
    }

    const updatedStep = game.currentStep + 1;
    const updatedMult = calculateMultiplier(game.minesCount, updatedStep, houseEdge);
    const potentialWin = round2(Number(game.betAmount) * updatedMult);

    const progressed = await MinesGame.findOneAndUpdate(
      { _id: game._id, status: 'active', currentStep: game.currentStep, openedTiles: { $ne: idx } },
      {
        $set: {
          currentStep: updatedStep,
          currentMultiplier: updatedMult,
          winAmount: potentialWin,
        },
        $push: { openedTiles: idx },
      },
      { new: true }
    );
    if (!progressed) {
      return { success: false, message: 'Tile already processed or game settled.' };
    }

    const safeTiles = GRID_SIZE - progressed.minesCount;
    if (progressed.currentStep >= safeTiles) {
      return executeCashout(progressed, true);
    }

    const nextMult = calculateMultiplier(progressed.minesCount, progressed.currentStep + 1, houseEdge);
    return {
      success: true,
      hit_mine: false,
      is_jackpot: false,
      status: 'active',
      message: `Safe! ${progressed.currentMultiplier}x`,
      tile_index: idx,
      step: progressed.currentStep,
      current_multiplier: progressed.currentMultiplier,
      potential_win: progressed.winAmount,
      next_multiplier: nextMult,
      game: formatPublicGame(progressed, false),
    };
  } finally {
    activeMinesLocks.delete(lockKey);
  }
};
