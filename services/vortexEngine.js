import crypto from 'crypto';
import env from '../config/env.js';
import AdminSetting from '../models/AdminSetting.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import VortexGame from '../models/VortexGame.js';
import { shouldHouseWin } from './houseProfitService.js';
import { round2 } from '../utils/istTime.js';

export const getRingsConfig = () => ({
  1: {
    name: 'Water Ring',
    sectors: [
      { label: '1.55X', type: 'mult', value: 1.55, weight: 28, color: '#0ea5e9' },
      { label: '+7X ⚡', type: 'advance_add', value: 7.0, weight: 14, color: '#8b5cf6', advance: true },
      { label: '4.85X', type: 'mult', value: 4.85, weight: 18, color: '#0284c7' },
      { label: '10X ⭐', type: 'mult', value: 10.0, weight: 8, color: '#eab308' },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 20, color: '#e11d48' },
      { label: '2.0X', type: 'mult', value: 2.0, weight: 22, color: '#06b6d4' },
      { label: '🌊 LEVEL UP', type: 'advance', value: 3.0, weight: 16, color: '#10b981', advance: true },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 18, color: '#be123c' },
    ],
  },
  2: {
    name: 'Earth Ring',
    sectors: [
      { label: '2.5X', type: 'mult', value: 2.5, weight: 26, color: '#10b981' },
      { label: '+20.5X 🔥', type: 'advance_add', value: 20.5, weight: 10, color: '#f97316', advance: true },
      { label: '7.7X', type: 'mult', value: 7.7, weight: 18, color: '#059669' },
      { label: '16X 💎', type: 'mult', value: 16.0, weight: 12, color: '#a855f7' },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 24, color: '#e11d48' },
      { label: '27.5X ⚡', type: 'mult', value: 27.5, weight: 8, color: '#eab308' },
      { label: '🌿 LEVEL UP', type: 'advance', value: 5.0, weight: 14, color: '#22c55e', advance: true },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 22, color: '#be123c' },
    ],
  },
  3: {
    name: 'Fire Ring',
    sectors: [
      { label: '3.9X', type: 'mult', value: 3.9, weight: 24, color: '#f97316' },
      { label: '12.5X', type: 'mult', value: 12.5, weight: 18, color: '#ea580c' },
      { label: '28X', type: 'mult', value: 28.0, weight: 14, color: '#d97706' },
      { label: '52X ⚡', type: 'mult', value: 52.0, weight: 10, color: '#eab308' },
      { label: '85X 💎', type: 'mult', value: 85.0, weight: 7, color: '#a855f7' },
      { label: '133X 👑', type: 'mult', value: 133.0, weight: 4, color: '#ec4899' },
      { label: '👑 200X', type: 'mult', value: 200.0, weight: 2, color: '#fbbf24' },
      { label: '🎁 BONUS', type: 'bonus', value: 50.0, weight: 6, color: '#10b981' },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 28, color: '#e11d48' },
      { label: '💥 BLAST', type: 'bust', value: 0, weight: 26, color: '#be123c' },
    ],
  },
});

const pickWeightedSector = (sectors, forceBust = false) => {
  if (forceBust) {
    const busts = sectors
      .map((s, idx) => ({ s, idx }))
      .filter((x) => x.s.type === 'bust');
    if (busts.length > 0) {
      return busts[Math.floor(Math.random() * busts.length)];
    }
  }
  const totalWeight = sectors.reduce((sum, s) => sum + s.weight, 0);
  let r = Math.floor(Math.random() * totalWeight) + 1;
  for (let i = 0; i < sectors.length; i += 1) {
    r -= sectors[i].weight;
    if (r <= 0) return { s: sectors[i], idx: i };
  }
  return { s: sectors[0], idx: 0 };
};

export const formatVortexGame = (g) => ({
  id: String(g._id),
  game_id: g.gameId,
  bet_amount: Number(g.betAmount),
  remaining_bet_amount: Number(g.remainingBetAmount),
  current_ring: g.currentRing,
  current_multiplier: Number(g.currentMultiplier),
  payout_amount: Number(g.payoutAmount),
  part_cashout_amount: Number(g.partCashoutAmount || 0),
  part_cashed_out: Boolean(g.partCashedOut),
  can_part_cashout: g.status === 'active' && !g.partCashedOut && Number(g.currentMultiplier || 1) > 1.0,
  win_amount: Number(g.winAmount || 0),
  spin_history: g.spinHistory || [],
  status: g.status,
  created_at: g.createdAt,
});

export const executeCashout = async (game, isAutoWin = false) => {
  const setting = await AdminSetting.getCurrent();
  const activeBet = Number(game.remainingBetAmount || game.betAmount);
  const payoutAmt = Number(game.payoutAmount || 0);
  const profit = Math.max(0, round2(payoutAmt - activeBet));
  const commPct = Number(setting.winCommissionPercent ?? 0);
  const commission = round2((profit * commPct) / 100);
  const netPayout = round2(payoutAmt - commission);
  const totalWon = round2(netPayout + Number(game.partCashoutAmount || 0));

  const locked = await VortexGame.findOneAndUpdate(
    { _id: game._id, status: 'active' },
    {
      $set: {
        status: 'cashed_out',
        commissionAmount: commission,
        winAmount: totalWon,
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
      notes: `Vortex cashout ₹${netPayout} (${locked.currentMultiplier}x) on #${locked.gameId}`,
    });
  }

  return {
    success: true,
    status: 'cashed_out',
    is_auto_win: isAutoWin,
    message: isAutoWin ? `MAX 200X! Won ₹${netPayout.toFixed(2)}` : `Cashed out ₹${netPayout.toFixed(2)}!`,
    net_payout: netPayout,
    total_won: totalWon,
    commission,
    new_balance: updatedUser ? round2(updatedUser.balance) : 0,
    game: formatVortexGame(locked),
  };
};

const activeVortexLocks = new Set();

export const startGame = async (user, amount) => {
  const lockKey = String(user._id);
  if (activeVortexLocks.has(lockKey)) {
    return { success: false, message: 'Vortex request already in progress.' };
  }
  activeVortexLocks.add(lockKey);

  try {
    const existing = await VortexGame.findOne({ user: user._id, status: 'active' });
    if (existing) {
      return { success: false, message: 'You already have an active Vortex session.' };
    }

    const setting = await AdminSetting.getCurrent();
    const minBet = Number(setting.vortexMinBet ?? 1);
    const maxBet = Number(setting.vortexMaxBet ?? 25000);
    const stake = round2(amount);

    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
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
    const gameId = `VX${Date.now()}${Math.floor(10 + Math.random() * 89)}`;
    const serverSeed = crypto.randomBytes(24).toString('hex');
    const seedHash = crypto.createHash('sha256').update(`${serverSeed}:${gameId}:${env.jwtSecret}`).digest('hex');

    let game;
    try {
      await Transaction.create({
        user: updatedUser._id,
        type: 'bet_placed',
        amount: stake,
        balanceBefore,
        balanceAfter,
        status: 'completed',
        notes: `Vortex bet ₹${stake} on #${gameId}`,
      });

      game = await VortexGame.create({
        gameId,
        user: updatedUser._id,
        betAmount: stake,
        remainingBetAmount: stake,
        currentRing: 1,
        currentMultiplier: 1.0,
        payoutAmount: stake,
        serverSeed,
        seedHash,
      });
    } catch (err) {
      await User.updateOne({ _id: updatedUser._id }, { $inc: { balance: stake } }).catch(() => {});
      throw err;
    }

    return {
      success: true,
      message: 'Vortex session started! Spin the wheel.',
      new_balance: balanceAfter,
      game: formatVortexGame(game),
    };
  } finally {
    activeVortexLocks.delete(lockKey);
  }
};

export const spin = async (user) => {
  const lockKey = String(user._id);
  if (activeVortexLocks.has(lockKey)) {
    return { success: false, message: 'Vortex spin already in progress.' };
  }
  activeVortexLocks.add(lockKey);

  try {
    const game = await VortexGame.findOne({ user: user._id, status: 'active' });
    if (!game) return { success: false, message: 'No active Vortex session.' };

    const rings = getRingsConfig();
    const ring = rings[game.currentRing] || rings[1];
    const setting = await AdminSetting.getCurrent();

    let forceBust = false;
    if (setting.vortexMaxMultiplierCap > 0 && game.currentMultiplier >= setting.vortexMaxMultiplierCap) {
      forceBust = true;
    } else if (setting.vortexControlMode !== 'fair' && (await shouldHouseWin(setting))) {
      forceBust = true;
    }

    const { s: sector, idx: sectorIndex } = pickWeightedSector(ring.sectors, forceBust);
    const sectorAngle = 360 / ring.sectors.length;
    const fullTurns = Math.floor(Math.random() * 3) + 4;
    const stopAngle = fullTurns * 360 + (360 - (sectorIndex * sectorAngle + sectorAngle / 2));

    const spinEntry = {
      ring: game.currentRing,
      sector_index: sectorIndex,
      label: sector.label,
      type: sector.type,
      value: sector.value,
      stop_angle: round2(stopAngle),
      timestamp: new Date().toISOString(),
    };

    if (sector.type === 'bust') {
      const busted = await VortexGame.findOneAndUpdate(
        { _id: game._id, status: 'active', currentMultiplier: game.currentMultiplier },
        {
          $set: {
            status: 'busted',
            payoutAmount: 0,
            winAmount: Number(game.partCashoutAmount || 0),
          },
          $push: { spinHistory: spinEntry },
        },
        { new: true }
      );
      if (!busted) return { success: false, message: 'Vortex state changed, please retry.' };

      return {
        success: true,
        result: 'bust',
        status: 'busted',
        message: 'BLAST! Better luck next time.',
        spin: spinEntry,
        game: formatVortexGame(busted),
      };
    }

    const newMultiplier =
      sector.type === 'advance_add'
        ? round2(Number(game.currentMultiplier) + sector.value)
        : Math.max(Number(game.currentMultiplier), sector.value);

    const activeBet = Number(game.remainingBetAmount || game.betAmount);
    const nextPayout = round2(activeBet * newMultiplier);
    const isAdvanced = Boolean(sector.advance && game.currentRing < 3);
    const nextRing = isAdvanced ? game.currentRing + 1 : game.currentRing;

    const progressed = await VortexGame.findOneAndUpdate(
      { _id: game._id, status: 'active', currentMultiplier: game.currentMultiplier },
      {
        $set: {
          currentMultiplier: newMultiplier,
          payoutAmount: nextPayout,
          currentRing: nextRing,
        },
        $push: { spinHistory: spinEntry },
      },
      { new: true }
    );
    if (!progressed) return { success: false, message: 'Vortex state changed, please retry.' };

    if (newMultiplier >= 200.0) {
      const autoWin = await executeCashout(progressed, true);
      return { ...autoWin, spin: spinEntry };
    }

    return {
      success: true,
      result: 'win',
      status: 'active',
      is_advanced: isAdvanced,
      message: isAdvanced ? `Level Up to Ring ${progressed.currentRing}! (${newMultiplier}x)` : `Hit ${sector.label}!`,
      spin: spinEntry,
      game: formatVortexGame(progressed),
    };
  } finally {
    activeVortexLocks.delete(lockKey);
  }
};

export const partCashout = async (user) => {
  const lockKey = String(user._id);
  if (activeVortexLocks.has(lockKey)) {
    return { success: false, message: 'Vortex action already in progress.' };
  }
  activeVortexLocks.add(lockKey);

  try {
    const game = await VortexGame.findOne({ user: user._id, status: 'active' });
    if (!game) return { success: false, message: 'No active Vortex session.' };
    if (game.partCashedOut || game.currentMultiplier <= 1.0) {
      return { success: false, message: 'Part cashout not available right now.' };
    }

    const halfPayout = round2(Number(game.payoutAmount) / 2);
    const activeBet = Number(game.remainingBetAmount || game.betAmount);
    const nextPartCashout = round2(Number(game.partCashoutAmount || 0) + halfPayout);
    const nextRemainingBet = round2(activeBet / 2);
    const nextRemainingPayout = round2(Number(game.payoutAmount) - halfPayout);

    // Atomic conditional lock prevents double 50% cashout exploit
    const claimed = await VortexGame.findOneAndUpdate(
      { _id: game._id, user: user._id, status: 'active', partCashedOut: false, currentMultiplier: { $gt: 1.0 } },
      {
        $set: {
          partCashedOut: true,
          partCashoutAmount: nextPartCashout,
          remainingBetAmount: nextRemainingBet,
          payoutAmount: nextRemainingPayout,
        },
      },
      { new: true }
    );
    if (!claimed) {
      return { success: false, message: 'Part cashout already claimed or game settled.' };
    }

    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id },
      { $inc: { balance: halfPayout } },
      { new: true }
    );

    if (updatedUser) {
      const balanceAfter = round2(updatedUser.balance);
      const balanceBefore = round2(balanceAfter - halfPayout);
      await Transaction.create({
        user: updatedUser._id,
        type: 'bet_won',
        amount: halfPayout,
        balanceBefore,
        balanceAfter,
        status: 'completed',
        notes: `Vortex 50% part cashout ₹${halfPayout} on #${claimed.gameId}`,
      });
    }

    return {
      success: true,
      message: `50% Part Payout ₹${halfPayout.toFixed(2)} credited!`,
      cashed_out_half: halfPayout,
      remaining_payout: claimed.payoutAmount,
      new_balance: updatedUser ? round2(updatedUser.balance) : 0,
      game: formatVortexGame(claimed),
    };
  } finally {
    activeVortexLocks.delete(lockKey);
  }
};
