import AdminSetting from '../models/AdminSetting.js';
import AviatorBet from '../models/AviatorBet.js';
import AviatorRound from '../models/AviatorRound.js';
import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  calculateFlightDuration,
  calculateMultiplierAtTime,
  CRASH_COOLDOWN,
  generateCrashMultiplier,
  getCurrentRound,
} from '../services/aviatorEngine.js';

export const getDashboardStatus = asyncHandler(async (req, res) => {
  const roundData = await getCurrentRound();
  const round = roundData.roundModel;
  const setting = await AdminSetting.getCurrent();

  const activeBets = await AviatorBet.find({ roundId: round.roundId })
    .populate('user', 'name phone email')
    .sort({ _id: -1 });

  const totalWagered = activeBets.reduce((sum, b) => sum + Number(b.amount), 0);
  const totalCashedOut = activeBets
    .filter((b) => b.status === 'cashed_out')
    .reduce((sum, b) => sum + Number(b.winAmount || 0), 0);
  const pendingExposure = activeBets
    .filter((b) => b.status === 'pending')
    .reduce((sum, b) => sum + Number(b.amount), 0);

  const recentRounds = await AviatorRound.find({ status: 'completed' })
    .sort({ _id: -1 })
    .limit(50);

  res.json({
    success: true,
    round_data: {
      round_id: roundData.round_id,
      status: roundData.status,
      current_multiplier: roundData.current_multiplier,
      crash_multiplier: roundData.crash_multiplier,
      remaining_betting_seconds: roundData.remaining_betting_seconds,
      remaining_cooldown_seconds: roundData.remaining_cooldown_seconds,
      is_manual: Boolean(round.isManual),
      manual_crash_multiplier: round.manualCrashMultiplier ? Number(round.manualCrashMultiplier) : null,
    },
    exposure: {
      total_bets_count: activeBets.length,
      total_wagered: Math.round(totalWagered * 100) / 100,
      pending_exposure: Math.round(pendingExposure * 100) / 100,
      total_cashed_out: Math.round(totalCashedOut * 100) / 100,
    },
    active_bets: activeBets.map((b) => ({
      id: String(b._id),
      player: b.user?.name || 'User',
      phone: b.user?.phone || '-',
      bet_slot: b.betSlot,
      amount: Number(b.amount),
      auto_cashout: b.autoCashout ? Number(b.autoCashout) : null,
      cashout_multiplier: b.cashoutMultiplier ? Number(b.cashoutMultiplier) : null,
      win_amount: Number(b.winAmount || 0),
      status: b.status,
    })),
    recent_rounds: recentRounds.map((r) => ({
      id: String(r._id),
      round_id: r.roundId,
      crash_multiplier: Number(r.crashMultiplier),
      total_bets_count: r.totalBetsCount,
      total_bet_amount: Number(r.totalBetAmount),
      total_payout_amount: Number(r.totalPayoutAmount),
      is_manual: Boolean(r.isManual),
      end_time: r.endTime,
    })),
    settings: {
      is_aviator_active: setting.isGameActive('aviator'),
      aviator_min_bet: Number(setting.aviatorMinBet),
      aviator_max_bet: Number(setting.aviatorMaxBet),
      aviator_manual_multiplier:
        setting.aviatorManualMultiplier !== null ? Number(setting.aviatorManualMultiplier) : null,
      win_commission_percent: Number(setting.winCommissionPercent),
      house_profit_rate: Number(setting.houseProfitRate),
      auto_result_mode: Boolean(setting.autoResultMode),
    },
  });
});

export const setManualCrashMultiplier = asyncHandler(async (req, res) => {
  const { roundId, crashMultiplier } = req.validated;

  const setting = await AdminSetting.getCurrent();
  setting.aviatorManualMultiplier = crashMultiplier;
  await setting.save();

  const roundData = await getCurrentRound();
  const round = roundData.roundModel;

  if (roundId && roundId !== round.roundId) {
    const specified = await AviatorRound.findOne({
      roundId,
      status: { $ne: 'completed' },
    });
    if (specified) {
      const flightDuration = calculateFlightDuration(crashMultiplier);
      specified.isManual = true;
      specified.manualCrashMultiplier = crashMultiplier;
      specified.crashMultiplier = crashMultiplier;
      specified.crashTime = new Date(
        specified.flightStartTime.getTime() + Math.round(flightDuration * 1000)
      );
      specified.endTime = new Date(specified.crashTime.getTime() + CRASH_COOLDOWN * 1000);
      await specified.save();
    }
  }

  const now = new Date();
  round.isManual = true;
  round.manualCrashMultiplier = crashMultiplier;

  if (roundData.status === 'betting') {
    const flightDuration = calculateFlightDuration(crashMultiplier);
    round.crashMultiplier = crashMultiplier;
    round.crashTime = new Date(
      round.flightStartTime.getTime() + Math.round(flightDuration * 1000)
    );
    round.endTime = new Date(round.crashTime.getTime() + CRASH_COOLDOWN * 1000);
    await round.save();
  } else if (roundData.status === 'flying') {
    const elapsedSeconds = Math.max(0, (now.getTime() - round.flightStartTime.getTime()) / 1000);
    const currentMult = calculateMultiplierAtTime(elapsedSeconds, Number(round.crashMultiplier));

    if (crashMultiplier <= currentMult) {
      round.crashMultiplier = Math.max(1.0, currentMult);
      round.crashTime = now;
      round.endTime = new Date(now.getTime() + CRASH_COOLDOWN * 1000);
    } else {
      const flightDuration = calculateFlightDuration(crashMultiplier);
      round.crashMultiplier = crashMultiplier;
      round.crashTime = new Date(
        round.flightStartTime.getTime() + Math.round(flightDuration * 1000)
      );
      round.endTime = new Date(round.crashTime.getTime() + CRASH_COOLDOWN * 1000);
    }
    await round.save();
  } else {
    await round.save();
  }

  res.json({
    success: true,
    message: `Crash point locked to ${crashMultiplier.toFixed(2)}x! Active Round #${round.roundId} aur sabhi upcoming rounds ab is point par crash honge.`,
  });
});

export const clearManualCrashMultiplier = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  setting.aviatorManualMultiplier = null;
  await setting.save();

  const roundData = await getCurrentRound();
  const round = roundData.roundModel;

  if (roundData.status === 'betting') {
    const freshMultiplier = generateCrashMultiplier();
    const flightDuration = calculateFlightDuration(freshMultiplier);
    round.isManual = false;
    round.manualCrashMultiplier = null;
    round.crashMultiplier = freshMultiplier;
    round.crashTime = new Date(
      round.flightStartTime.getTime() + Math.round(flightDuration * 1000)
    );
    round.endTime = new Date(round.crashTime.getTime() + CRASH_COOLDOWN * 1000);
    await round.save();
  }

  res.json({
    success: true,
    message: 'Manual Lock hata diya gaya hai. Aviator game ab Auto Random Mode me chalega.',
  });
});

export const updateSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  Object.assign(setting, req.validated);
  await setting.save();

  res.json({
    success: true,
    message: 'Aviator settings updated successfully!',
    settings: {
      is_aviator_active: setting.isGameActive('aviator'),
      aviator_min_bet: Number(setting.aviatorMinBet),
      aviator_max_bet: Number(setting.aviatorMaxBet),
      win_commission_percent: Number(setting.winCommissionPercent),
      house_profit_rate: Number(setting.houseProfitRate),
      auto_result_mode: Boolean(setting.autoResultMode),
    },
  });
});

export const toggleGameStatus = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const nextVal = !setting.isGameActive('aviator');
  setting.gameStatuses.set('aviator', nextVal);
  await setting.save();

  res.json({
    success: true,
    is_aviator_active: nextVal,
    message: nextVal
      ? 'Aviator game is now ACTIVE.'
      : 'Aviator game has been PAUSED (INACTIVE).',
  });
});

export const getWinners = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 25;

  const filter = { status: 'cashed_out' };

  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingUsers = await User.find({
      $or: [{ name: regex }, { phone: regex }, { email: regex }],
    }).select('_id');
    const userIds = matchingUsers.map((u) => u._id);

    filter.$or = [{ roundId: regex }, { user: { $in: userIds } }];
  }

  const [totalWinners, payoutAgg, wonBets] = await Promise.all([
    AviatorBet.countDocuments(filter),
    AviatorBet.aggregate([
      { $match: filter },
      { $group: { _id: null, total_payout: { $sum: '$winAmount' } } },
    ]),
    AviatorBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: Math.round(Number(payoutAgg[0]?.total_payout || 0) * 100) / 100,
    page,
    total_pages: Math.max(1, Math.ceil(totalWinners / limit)),
    winners: wonBets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      player: b.user?.name || 'User',
      phone: b.user?.phone || '-',
      bet_slot: b.betSlot,
      amount: Number(b.amount),
      cashout_multiplier: Number(b.cashoutMultiplier || 1),
      profit: Math.max(0, Math.round((Number(b.winAmount || 0) - Number(b.amount)) * 100) / 100),
      win_amount: Number(b.winAmount || 0),
      cashed_out_at: b.cashedOutAt || b.createdAt,
    })),
  });
});
