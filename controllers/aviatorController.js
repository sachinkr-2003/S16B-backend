import AviatorBet from '../models/AviatorBet.js';
import AviatorRound from '../models/AviatorRound.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  buildPublicStatusPayload,
  cancelBet as engineCancelBet,
  cashOut as engineCashOut,
  cashOutAll as engineCashOutAll,
  getCurrentRound,
  placeBet as enginePlaceBet,
  placeDoubleBet as enginePlaceDoubleBet,
} from '../services/aviatorEngine.js';

export const getLiveStatus = asyncHandler(async (req, res) => {
  const roundData = await getCurrentRound();
  const payload = await buildPublicStatusPayload(roundData);

  let balance = 0;
  let myActiveBets = [];
  let latestWin = null;

  if (req.user) {
    balance = Number(req.user.balance);
    const activeBets = await AviatorBet.find({
      user: req.user._id,
      roundId: roundData.round_id,
      status: { $ne: 'cancelled' },
    });

    myActiveBets = activeBets.map((bet) => ({
      id: String(bet._id),
      bet_slot: bet.betSlot,
      amount: Number(bet.amount),
      auto_cashout: bet.autoCashout ? Number(bet.autoCashout) : null,
      cashout_multiplier: bet.cashoutMultiplier ? Number(bet.cashoutMultiplier) : null,
      win_amount: Number(bet.winAmount || 0),
      status: bet.status,
    }));

    const prevRound = await AviatorRound.findOne({
      status: 'completed',
      roundId: { $ne: roundData.round_id },
    }).sort({ _id: -1 });

    if (prevRound) {
      const wonBets = await AviatorBet.find({
        user: req.user._id,
        roundId: prevRound.roundId,
        status: 'cashed_out',
      });
      if (wonBets.length > 0) {
        const winSum = wonBets.reduce((sum, b) => sum + Number(b.winAmount || 0), 0);
        latestWin = {
          round_id: prevRound.roundId,
          win_amount: Math.round(winSum * 100) / 100,
          cashout_multiplier: Number(wonBets[0].cashoutMultiplier),
        };
      }
    }
  }

  res.json({
    ...payload,
    balance,
    my_active_bets: myActiveBets,
    latest_win: latestWin,
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const { betSlot, amount, autoCashout } = req.validated;
  const result = await enginePlaceBet(req.user, betSlot, amount, autoCashout);
  if (!result.success) {
    return res.status(422).json(result);
  }
  return res.json(result);
});

export const cancelBet = asyncHandler(async (req, res) => {
  const { betId } = req.validated;
  const result = await engineCancelBet(req.user, betId);
  if (!result.success) {
    return res.status(422).json(result);
  }
  return res.json(result);
});

export const cashOut = asyncHandler(async (req, res) => {
  const { betSlot } = req.validated;
  const result = await engineCashOut(req.user, betSlot);
  if (!result.success) {
    return res.status(422).json(result);
  }
  return res.json(result);
});

export const placeDoubleBet = asyncHandler(async (req, res) => {
  const { bets } = req.validated;
  const result = await enginePlaceDoubleBet(req.user, bets);
  if (!result.success) {
    return res.status(422).json(result);
  }
  return res.json(result);
});

export const cashOutAll = asyncHandler(async (req, res) => {
  const result = await engineCashOutAll(req.user);
  if (!result.success) {
    return res.status(422).json(result);
  }
  return res.json(result);
});

export const getMyBets = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [statsAgg] = await AviatorBet.aggregate([
    { $match: { user: userId } },
    {
      $group: {
        _id: null,
        total_bets: { $sum: 1 },
        total_wagered: { $sum: '$amount' },
        total_won: {
          $sum: {
            $cond: [{ $eq: ['$status', 'cashed_out'] }, '$winAmount', 0],
          },
        },
      },
    },
  ]);

  const totalWagered = Number(statsAgg?.total_wagered || 0);
  const totalWon = Number(statsAgg?.total_won || 0);

  const bets = await AviatorBet.find({ user: userId })
    .sort({ _id: -1 })
    .limit(30)
    .select('roundId betSlot amount autoCashout cashoutMultiplier winAmount status createdAt');

  res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      round_id: b.roundId,
      bet_slot: b.betSlot,
      amount: Number(b.amount),
      auto_cashout: b.autoCashout ? Number(b.autoCashout) : null,
      cashout_multiplier: b.cashoutMultiplier ? Number(b.cashoutMultiplier) : null,
      win_amount: Number(b.winAmount || 0),
      status: b.status,
      created_at: b.createdAt,
    })),
    stats: {
      total_bets: Number(statsAgg?.total_bets || 0),
      total_wagered: Math.round(totalWagered * 100) / 100,
      total_won: Math.round(totalWon * 100) / 100,
      net_profit: Math.round((totalWon - totalWagered) * 100) / 100,
    },
  });
});

export const getHistory = asyncHandler(async (req, res) => {
  const rounds = await AviatorRound.find({ status: 'completed' })
    .sort({ _id: -1 })
    .limit(30)
    .select('roundId crashMultiplier startTime endTime createdAt');

  res.json({
    success: true,
    rounds: rounds.map((r) => ({
      id: String(r._id),
      round_id: r.roundId,
      crash_multiplier: Number(r.crashMultiplier),
      start_time: r.startTime,
      end_time: r.endTime,
      created_at: r.createdAt,
    })),
  });
});
