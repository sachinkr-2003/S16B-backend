import ApiError from '../utils/ApiError.js';

export const validatePlaceBet = (req, res, next) => {
  const betSlot = Number(req.body.bet_slot);
  const amount = Number(req.body.amount);
  const autoCashout =
    req.body.auto_cashout !== undefined && req.body.auto_cashout !== null && req.body.auto_cashout !== ''
      ? Number(req.body.auto_cashout)
      : null;

  if (![1, 2].includes(betSlot)) {
    return next(new ApiError(422, 'bet_slot must be 1 or 2.'));
  }
  if (!Number.isFinite(amount) || amount < 1) {
    return next(new ApiError(422, 'Bet amount must be at least ₹1.'));
  }
  if (autoCashout !== null && (!Number.isFinite(autoCashout) || autoCashout < 1.01)) {
    return next(new ApiError(422, 'Auto cashout must be at least 1.01x.'));
  }

  req.validated = { betSlot, amount, autoCashout };
  return next();
};

export const validatePlaceDoubleBet = (req, res, next) => {
  const rawBets = req.body.bets;
  if (!Array.isArray(rawBets) || rawBets.length < 1 || rawBets.length > 2) {
    return next(new ApiError(422, 'Provide 1 or 2 bets in bets array.'));
  }

  const parsed = [];
  const seen = new Set();
  for (const item of rawBets) {
    const betSlot = Number(item?.bet_slot);
    const amount = Number(item?.amount);
    const autoCashout =
      item?.auto_cashout !== undefined && item?.auto_cashout !== null && item?.auto_cashout !== ''
        ? Number(item.auto_cashout)
        : null;

    if (![1, 2].includes(betSlot) || seen.has(betSlot)) {
      return next(new ApiError(422, 'Each entry must target unique bet_slot 1 or 2.'));
    }
    if (!Number.isFinite(amount) || amount < 1) {
      return next(new ApiError(422, 'Bet amount must be at least ₹1.'));
    }
    if (autoCashout !== null && (!Number.isFinite(autoCashout) || autoCashout < 1.01)) {
      return next(new ApiError(422, 'Auto cashout must be at least 1.01x.'));
    }
    seen.add(betSlot);
    parsed.push({ betSlot, amount, autoCashout });
  }

  req.validated = { bets: parsed };
  return next();
};

export const validateCancelBet = (req, res, next) => {
  const { bet_id: betId } = req.body;
  if (!betId || typeof betId !== 'string') {
    return next(new ApiError(422, 'Valid bet_id is required.'));
  }
  req.validated = { betId };
  return next();
};

export const validateCashOut = (req, res, next) => {
  const betSlot = Number(req.body.bet_slot);
  if (![1, 2].includes(betSlot)) {
    return next(new ApiError(422, 'bet_slot must be 1 or 2.'));
  }
  req.validated = { betSlot };
  return next();
};

export const validateManualCrash = (req, res, next) => {
  const crashMultiplier = Number(req.body.crash_multiplier);
  if (!Number.isFinite(crashMultiplier) || crashMultiplier < 1.0 || crashMultiplier > 500.0) {
    return next(new ApiError(422, 'Crash multiplier must be between 1.00x and 500.00x.'));
  }
  req.validated = {
    roundId: req.body.round_id ? String(req.body.round_id) : null,
    crashMultiplier: Math.round(crashMultiplier * 100) / 100,
  };
  return next();
};

export const validateAviatorSettings = (req, res, next) => {
  const minBet = Number(req.body.aviator_min_bet);
  const maxBet = Number(req.body.aviator_max_bet);
  if (!Number.isFinite(minBet) || minBet < 1 || minBet > 50000) {
    return next(new ApiError(422, 'Min bet must be between 1 and 50000.'));
  }
  if (!Number.isFinite(maxBet) || maxBet < minBet || maxBet > 500000) {
    return next(new ApiError(422, 'Max bet must be >= min bet and <= 500000.'));
  }

  const payload = {
    aviatorMinBet: minBet,
    aviatorMaxBet: maxBet,
  };

  if (req.body.win_commission_percent !== undefined) {
    const comm = Number(req.body.win_commission_percent);
    if (!Number.isFinite(comm) || comm < 0 || comm > 100) {
      return next(new ApiError(422, 'Commission percent must be between 0 and 100.'));
    }
    payload.winCommissionPercent = comm;
  }

  if (req.body.house_profit_rate !== undefined) {
    const rate = Number(req.body.house_profit_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return next(new ApiError(422, 'House profit rate must be between 0 and 100.'));
    }
    payload.houseProfitRate = rate;
  }

  if (req.body.auto_result_mode !== undefined) {
    payload.autoResultMode = Boolean(req.body.auto_result_mode);
  }

  req.validated = payload;
  return next();
};
