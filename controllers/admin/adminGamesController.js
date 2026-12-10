import mongoose from 'mongoose';
import AdminSetting from '../../models/AdminSetting.js';
import AndarBaharBet from '../../models/AndarBaharBet.js';
import AndarBaharRound from '../../models/AndarBaharRound.js';
import Bet from '../../models/Bet.js';
import DragonTigerBet from '../../models/DragonTigerBet.js';
import DragonTigerRound from '../../models/DragonTigerRound.js';
import GameSlot from '../../models/GameSlot.js';
import HorseRaceBet from '../../models/HorseRaceBet.js';
import HorseRaceRound from '../../models/HorseRaceRound.js';
import MinesGame from '../../models/MinesGame.js';
import Result, { SLOT_KEYS } from '../../models/Result.js';
import RouletteBet from '../../models/RouletteBet.js';
import RouletteRound from '../../models/RouletteRound.js';
import SportsMatch from '../../models/SportsMatch.js';
import SportsMarket from '../../models/SportsMarket.js';
import SportsRunner from '../../models/SportsRunner.js';
import TeenPattiBet from '../../models/TeenPattiBet.js';
import TeenPattiRound from '../../models/TeenPattiRound.js';
import User from '../../models/User.js';
import VortexGame from '../../models/VortexGame.js';
import WingoBet from '../../models/WingoBet.js';
import WingoPeriod from '../../models/WingoPeriod.js';
import { getCurrentRound as getAbRound, getMultipliers as getAbMults, simulateGame as simulateAb } from '../../services/andarBaharEngine.js';
import { testApiConnection } from '../../services/cricketApiService.js';
import { settleMarket, syncMatches } from '../../services/cricketEngine.js';
import { getCurrentRound as getDtRound } from '../../services/dragonTigerEngine.js';
import { getCurrentRound as getHrRound } from '../../services/horseRacingEngine.js';
import { getSlotScheduleStatus, publishResultAndProcessPayouts } from '../../services/lotteryEngine.js';
import { executeCashout as minesExecuteCashout, formatPublicGame as formatMinesGame } from '../../services/minesEngine.js';
import { doesBetWin, getCurrentRound as getRouletteRound } from '../../services/rouletteEngine.js';
import { getCurrentRound as getTpRound } from '../../services/teenPattiEngine.js';
import { executeCashout as vortexExecuteCashout, formatVortexGame } from '../../services/vortexEngine.js';
import { evaluateBetMultiplier as evalWingoBet, getCurrentPeriod as getWingoPeriod } from '../../services/wingoEngine.js';
import { getIstParts, istDateTimeToUtc, istMidnightUtc, round2 } from '../../utils/istTime.js';
import ApiError from '../../utils/ApiError.js';
import asyncHandler from '../../utils/asyncHandler.js';

const findMatchingUserIds = async (search) => {
  if (!search) return null;
  const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const users = await User.find({ $or: [{ name: regex }, { phone: regex }, { email: regex }] }).select('_id');
  return { regex, userIds: users.map((u) => u._id) };
};

// ======================== LOTTERY ADMIN ========================
export const getLotteryAdmin = asyncHandler(async (req, res) => {
  await GameSlot.ensureDefaults();
  const { dateStr: todayStr } = getIstParts();
  const date = String(req.query.date || todayStr);

  const [setting, slots, results, schedule, recentWinners] = await Promise.all([
    AdminSetting.getCurrent(),
    GameSlot.find({ isActive: true }).sort({ displayOrder: 1 }),
    Result.find({ resultDate: date }),
    getSlotScheduleStatus(),
    Bet.find({ status: 'won', resultDate: date }).populate('user', 'name phone').sort({ _id: -1 }).limit(30),
  ]);

  const targetSlot = String(req.query.slot_time || schedule.nextUpcomingSlot?.slot_time || slots[0]?.slotTime || '');
  const betsOnTarget = await Bet.find({ resultDate: date, slotTime: targetSlot })
    .populate('user', 'name phone')
    .sort({ _id: -1 });

  res.json({
    success: true,
    is_active: setting.isGameActive('lottery'),
    win_multiplier: Number(setting.winMultiplier || 90),
    date,
    target_slot: targetSlot,
    next_upcoming_slot: schedule.nextUpcomingSlot,
    slots,
    results,
    bets_on_target: betsOnTarget,
    recent_winners: recentWinners,
  });
});

export const saveLotteryManualResult = asyncHandler(async (req, res) => {
  const { result_date: resultDate, slot_time: slotTime, publish_now: publishNow, numbers } = req.body;
  if (!resultDate || !slotTime || !numbers) {
    throw new ApiError(422, 'result_date, slot_time, and numbers (XA..XJ) are required.');
  }

  for (const k of SLOT_KEYS) {
    if (!/^\d{2}$/.test(String(numbers[k] ?? ''))) {
      throw new ApiError(422, `${k} must be a 2-digit number (00–99).`);
    }
  }

  const existing = await Result.findOne({ resultDate, slotTime });
  if (publishNow || existing?.status === 'published') {
    const result = await publishResultAndProcessPayouts(slotTime, resultDate, numbers, req.user._id);
    return res.json({ success: true, message: `Result published for ${resultDate} ${slotTime}!`, result });
  }

  const setting = await AdminSetting.getCurrent();
  const slotDt = istDateTimeToUtc(resultDate, slotTime);
  const genDt = new Date(slotDt.getTime() - Number(setting.bettingLockMinutes ?? 2) * 60000);

  const doc = await Result.findOneAndUpdate(
    { resultDate, slotTime },
    {
      $set: {
        ...numbers,
        slotDatetime: slotDt,
        genDatetime: genDt,
        status: 'scheduled',
        isManual: true,
        createdBy: req.user._id,
      },
    },
    { upsert: true, new: true }
  );

  return res.json({ success: true, message: `Manual preset saved for ${resultDate} ${slotTime}.`, result: doc });
});

export const instantGenerateLottery = asyncHandler(async (req, res) => {
  const schedule = await getSlotScheduleStatus();
  const target = schedule.nextUpcomingSlot;
  if (!target) throw new ApiError(422, 'No upcoming slot available.');
  const result = await publishResultAndProcessPayouts(target.slot_time, target.result_date, null, req.user._id);
  res.json({ success: true, message: `Instant result published for ${target.slot_time}!`, result });
});

export const getLotteryWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'won' };
  if (req.query.date) filter.resultDate = String(req.query.date);
  if (req.query.slot_time) filter.slotTime = String(req.query.slot_time);

  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    const ors = [{ chosenNumber: regex }, { slotKey: regex }, { user: { $in: userIds } }];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    Bet.countDocuments(filter),
    Bet.aggregate([
      { $match: filter },
      { $group: { _id: null, total_payout: { $sum: '$winAmount' }, total_wager: { $sum: '$amount' } } },
    ]),
    Bet.find(filter)
      .populate('user', 'name phone balance')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    total_wager: round2(agg[0]?.total_wager || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners,
  });
});

// ======================== WINGO ADMIN ========================
export const getWingoAdmin = asyncHandler(async (req, res) => {
  const gameType = ['30s', '1m', '3m', '5m'].includes(req.query.type) ? req.query.type : '30s';
  const [setting, current] = await Promise.all([AdminSetting.getCurrent(), getWingoPeriod(gameType)]);

  const [activeBets, recentPeriods] = await Promise.all([
    WingoBet.find({ periodId: current.period_id }).populate('user', 'name phone').sort({ _id: -1 }),
    WingoPeriod.find({ gameType, status: 'completed' }).sort({ _id: -1 }).limit(30),
  ]);

  const totalPool = round2(activeBets.reduce((s, b) => s + Number(b.amount || 0), 0));
  const pendingBets = activeBets.filter((b) => b.status === 'pending');

  const exposure = {};
  const exposureMatrix = [];
  let safestNumber = 0;
  let lowestPayout = Infinity;

  for (let num = 0; num <= 9; num += 1) {
    const attr = WingoPeriod.getAttributesForNumber(num);
    let payoutSum = 0;
    let winCount = 0;
    for (const bet of pendingBets) {
      const mult = evalWingoBet(bet, num, attr);
      if (mult > 0) {
        payoutSum += Number(bet.amount) * mult;
        winCount += 1;
      }
    }
    const totalPayout = round2(payoutSum);
    exposure[num] = totalPayout;
    exposureMatrix.push({
      number: num,
      color: attr.color,
      size: attr.size,
      count: winCount,
      total_payout: totalPayout,
      net_profit: round2(totalPool - totalPayout),
    });
    if (totalPayout < lowestPayout) {
      lowestPayout = totalPayout;
      safestNumber = num;
    }
  }

  res.json({
    success: true,
    is_active: setting.isGameActive('wingo'),
    game_type: gameType,
    period: current.periodModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    total_pool: totalPool,
    safest_number: safestNumber,
    exposure,
    exposure_matrix: exposureMatrix,
    active_bets: activeBets,
    recent_periods: recentPeriods,
  });
});

export const setWingoManualTarget = asyncHandler(async (req, res) => {
  const { period_id: periodId, manual_color: manualColor, manual_size: manualSize } = req.body;
  const rawNum = req.body.manual_number ?? req.body.number;
  let mode = req.body.target_mode ? String(req.body.target_mode).trim() : '';

  if (!mode) {
    if (rawNum !== undefined && rawNum !== null && rawNum !== '') mode = 'number';
    else if (manualColor && manualSize) mode = 'combination';
    else if (manualColor) mode = 'color';
    else if (manualSize) mode = 'size';
  }

  if (!['number', 'color', 'size', 'combination'].includes(mode)) {
    throw new ApiError(422, 'Invalid target_mode (number, color, size, or combination).');
  }

  let parsedNum = null;
  if (mode === 'number') {
    parsedNum = Number(rawNum);
    if (!Number.isInteger(parsedNum) || parsedNum < 0 || parsedNum > 9) {
      throw new ApiError(422, 'Manual number must be an integer between 0 and 9.');
    }
  }

  if (['color', 'combination'].includes(mode) && !['green', 'red', 'violet', 'green_violet', 'red_violet'].includes(String(manualColor || ''))) {
    throw new ApiError(422, 'Invalid manual_color.');
  }
  if (['size', 'combination'].includes(mode) && !['big', 'small'].includes(String(manualSize || ''))) {
    throw new ApiError(422, 'Invalid manual_size.');
  }

  const query = periodId
    ? { periodId, status: { $ne: 'completed' } }
    : { gameType: req.body.game_type || '30s', status: { $ne: 'completed' } };
  const period = await WingoPeriod.findOne(query).sort({ _id: -1 });
  if (!period) throw new ApiError(404, 'Active period not found.');

  period.isManual = true;
  period.manualNumber = mode === 'number' ? parsedNum : null;
  period.manualColor = ['color', 'combination'].includes(mode) ? String(manualColor) : null;
  period.manualSize = ['size', 'combination'].includes(mode) ? String(manualSize) : null;
  await period.save();

  res.json({ success: true, message: `WinGo target locked for #${period.periodId}!`, period });
});

export const clearWingoManual = asyncHandler(async (req, res) => {
  const filter = req.body.period_id
    ? { periodId: req.body.period_id, status: { $ne: 'completed' } }
    : {
        status: { $ne: 'completed' },
        ...(req.body.game_type ? { gameType: String(req.body.game_type) } : {}),
      };
  await WingoPeriod.updateMany(filter, {
    $set: { isManual: false, manualNumber: null, manualColor: null, manualSize: null },
  });
  res.json({ success: true, message: 'Manual lock cleared. Auto mode active.' });
});

export const getWingoWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'won' };
  if (req.query.type && ['30s', '1m', '3m', '5m'].includes(req.query.type)) {
    filter.gameType = req.query.type;
  }
  if (req.query.date) {
    const start = istMidnightUtc(String(req.query.date));
    filter.createdAt = { $gte: start, $lt: new Date(start.getTime() + 86400000) };
  }
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ periodId: regex }, { betSelection: regex }, { user: { $in: userIds } }];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    WingoBet.countDocuments(filter),
    WingoBet.aggregate([{ $match: filter }, { $group: { _id: null, total_payout: { $sum: '$winAmount' } } }]),
    WingoBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners,
  });
});

// ======================== ANDAR BAHAR ADMIN ========================
export const getAndarBaharAdmin = asyncHandler(async (req, res) => {
  const [current, setting] = await Promise.all([getAbRound(), AdminSetting.getCurrent()]);
  const [activeBets, recentRounds] = await Promise.all([
    AndarBaharBet.find({ roundId: current.round_id }).populate('user', 'name phone').sort({ _id: -1 }),
    AndarBaharRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30),
  ]);

  const mults = getAbMults(setting);
  const pendingMain = activeBets.filter((b) => b.status === 'pending' && b.betType === 'main');
  const andarBets = pendingMain.filter((b) => b.betSelection === 'andar');
  const baharBets = pendingMain.filter((b) => b.betSelection === 'bahar');

  const totalPool = round2(activeBets.reduce((s, b) => s + Number(b.amount || 0), 0));
  const andarAmt = round2(andarBets.reduce((s, b) => s + Number(b.amount || 0), 0));
  const baharAmt = round2(baharBets.reduce((s, b) => s + Number(b.amount || 0), 0));
  const andarPayout = round2(andarAmt * mults.andar);
  const baharPayout = round2(baharAmt * mults.bahar);

  res.json({
    success: true,
    is_active: setting.isGameActive('andar_bahar'),
    round: current.roundModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    exposure: {
      total_pool: totalPool,
      total_bets_count: activeBets.length,
      andar_amount: andarAmt,
      andar_bets_count: andarBets.length,
      andar_projected_payout: andarPayout,
      house_profit_if_andar: round2(totalPool - andarPayout),
      bahar_amount: baharAmt,
      bahar_bets_count: baharBets.length,
      bahar_projected_payout: baharPayout,
      house_profit_if_bahar: round2(totalPool - baharPayout),
      safest_side: andarPayout <= baharPayout ? 'andar' : 'bahar',
    },
    active_bets: activeBets,
    recent_rounds: recentRounds,
    multipliers: mults,
  });
});

export const setAndarBaharManual = asyncHandler(async (req, res) => {
  const winner = req.body.winner;
  if (!['andar', 'bahar'].includes(winner)) throw new ApiError(422, 'Winner must be andar or bahar.');
  const current = await getAbRound();
  const round = current.roundModel;
  const sim = simulateAb(winner, round.jokerCard);

  round.isManual = true;
  round.manualWinningSide = winner;
  round.dealtCards = sim.dealtCards;
  round.winningSide = sim.winningSide;
  round.winningCard = sim.winningCard;
  round.totalCardsDealt = sim.totalCardsDealt;
  await round.save();

  res.json({ success: true, message: `Andar Bahar winner locked to ${winner.toUpperCase()}!` });
});

export const clearAndarBaharManual = asyncHandler(async (req, res) => {
  const current = await getAbRound();
  const round = current.roundModel;
  const sim = simulateAb(null, round.jokerCard);
  round.isManual = false;
  round.manualWinningSide = null;
  round.dealtCards = sim.dealtCards;
  round.winningSide = sim.winningSide;
  round.winningCard = sim.winningCard;
  round.totalCardsDealt = sim.totalCardsDealt;
  await round.save();
  res.json({ success: true, message: 'Manual lock cleared.' });
});

export const updateAndarBaharSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.andar_multiplier !== undefined) setting.andarMultiplier = Number(req.body.andar_multiplier);
  if (req.body.bahar_multiplier !== undefined) setting.baharMultiplier = Number(req.body.bahar_multiplier);
  if (req.body.min_bet !== undefined || req.body.andar_bahar_min_bet !== undefined) {
    setting.andarBaharMinBet = Number(req.body.andar_bahar_min_bet ?? req.body.min_bet);
  }
  if (req.body.max_bet !== undefined || req.body.andar_bahar_max_bet !== undefined) {
    setting.andarBaharMaxBet = Number(req.body.andar_bahar_max_bet ?? req.body.max_bet);
  }
  if (req.body.range_1_5 !== undefined || req.body.andar_bahar_range_1_5 !== undefined) {
    setting.andarBaharRange1_5 = Number(req.body.andar_bahar_range_1_5 ?? req.body.range_1_5);
  }
  if (req.body.range_6_10 !== undefined || req.body.andar_bahar_range_6_10 !== undefined) {
    setting.andarBaharRange6_10 = Number(req.body.andar_bahar_range_6_10 ?? req.body.range_6_10);
  }
  if (req.body.range_11_15 !== undefined || req.body.andar_bahar_range_11_15 !== undefined) {
    setting.andarBaharRange11_15 = Number(req.body.andar_bahar_range_11_15 ?? req.body.range_11_15);
  }
  if (req.body.range_16_25 !== undefined || req.body.andar_bahar_range_16_25 !== undefined) {
    setting.andarBaharRange16_25 = Number(req.body.andar_bahar_range_16_25 ?? req.body.range_16_25);
  }
  if (req.body.range_26_plus !== undefined || req.body.andar_bahar_range_26_plus !== undefined) {
    setting.andarBaharRange26Plus = Number(req.body.andar_bahar_range_26_plus ?? req.body.range_26_plus);
  }
  await setting.save();
  res.json({ success: true, message: 'Andar Bahar settings updated!' });
});

export const getAndarBaharWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'won' };
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ roundId: regex }, { betSelection: regex }, { user: { $in: userIds } }];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    AndarBaharBet.countDocuments(filter),
    AndarBaharBet.aggregate([{ $match: filter }, { $group: { _id: null, total_payout: { $sum: '$winAmount' } } }]),
    AndarBaharBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  const roundIds = [...new Set(winners.map((w) => w.roundId))];
  const rounds = await AndarBaharRound.find({ roundId: { $in: roundIds } }).select('roundId jokerCard winningSide');
  const roundMap = Object.fromEntries(rounds.map((r) => [r.roundId, r]));

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners: winners.map((w) => ({
      ...w.toObject(),
      joker_card: roundMap[w.roundId]?.jokerCard || null,
      winning_side: roundMap[w.roundId]?.winningSide || null,
    })),
  });
});

// ======================== MINES ADMIN ========================
const formatMinesAdminRow = (g) => ({
  ...formatMinesGame(g, true),
  jackpot_position: g.jackpotPosition ?? null,
  is_jackpot_win: Boolean(g.isJackpotWin),
  jackpot_win_amount: Number(g.jackpotWinAmount || 0),
  player: g.user?.name || 'User',
  phone: g.user?.phone || '-',
});

export const getMinesAdmin = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;
  const search = String(req.query.search || '').trim();
  const statusFilter = String(req.query.status || 'all');
  const jackpotOnly = req.query.jackpot === '1' || req.query.jackpot === 'true';

  const historyFilter = { status: { $ne: 'active' } };
  if (statusFilter !== 'all') historyFilter.status = statusFilter;
  if (jackpotOnly) historyFilter.isJackpotWin = true;
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    historyFilter.$or = [{ gameId: regex }, { user: { $in: userIds } }];
  }

  const [activeGames, totalRecent, recentGames, allStatsAgg, jackpotHitsCount] = await Promise.all([
    MinesGame.find({ status: 'active' }).populate('user', 'name phone').sort({ _id: -1 }),
    MinesGame.countDocuments(historyFilter),
    MinesGame.find(historyFilter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
    MinesGame.aggregate([
      {
        $group: {
          _id: null,
          total_games: { $sum: 1 },
          total_wagered: { $sum: '$betAmount' },
          total_won: { $sum: { $cond: [{ $eq: ['$status', 'cashed_out'] }, '$winAmount', 0] } },
        },
      },
    ]),
    MinesGame.countDocuments({ isJackpotWin: true }),
  ]);

  const totalWagered = round2(allStatsAgg[0]?.total_wagered || 0);
  const totalWon = round2(allStatsAgg[0]?.total_won || 0);
  const netProfit = round2(totalWagered - totalWon);
  const houseMargin = totalWagered > 0 ? round2((netProfit / totalWagered) * 100) : 0;
  const activeLiability = round2(
    activeGames.reduce((s, g) => s + Number(g.betAmount || 0) * Number(g.currentMultiplier || 1), 0)
  );

  res.json({
    success: true,
    is_active: setting.isGameActive('mines'),
    kpis: {
      active_count: activeGames.length,
      active_liability: activeLiability,
      total_wagered: totalWagered,
      total_games_count: Number(allStatsAgg[0]?.total_games || 0),
      net_profit: netProfit,
      house_margin: houseMargin,
      jackpot_hits_count: jackpotHitsCount,
    },
    active_games: activeGames.map(formatMinesAdminRow),
    recent_games: recentGames.map(formatMinesAdminRow),
    pagination: {
      page,
      per_page: perPage,
      total: totalRecent,
      last_page: Math.max(1, Math.ceil(totalRecent / perPage)),
    },
    settings: {
      mines_min_bet: setting.minesMinBet,
      mines_max_bet: setting.minesMaxBet,
      mines_house_edge: setting.minesHouseEdge,
      mines_control_mode: setting.minesControlMode,
      mines_rigged_rate: setting.minesRiggedRate,
      mines_force_blast_step: setting.minesForceBlastStep,
      mines_max_win_multiplier: setting.minesMaxWinMultiplier,
      mines_jackpot_pool: setting.minesJackpotPool,
      mines_jackpot_min_bet: setting.minesJackpotMinBet,
    },
  });
});

export const updateMinesSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.mines_min_bet !== undefined) setting.minesMinBet = Number(req.body.mines_min_bet);
  if (req.body.mines_max_bet !== undefined) setting.minesMaxBet = Number(req.body.mines_max_bet);
  if (req.body.mines_house_edge !== undefined) setting.minesHouseEdge = Number(req.body.mines_house_edge);
  if (req.body.mines_control_mode) setting.minesControlMode = req.body.mines_control_mode;
  if (req.body.mines_rigged_rate !== undefined) setting.minesRiggedRate = Number(req.body.mines_rigged_rate);
  if (req.body.mines_force_blast_step !== undefined) setting.minesForceBlastStep = Number(req.body.mines_force_blast_step);
  if (req.body.mines_max_win_multiplier !== undefined) setting.minesMaxWinMultiplier = Number(req.body.mines_max_win_multiplier);
  if (req.body.mines_jackpot_pool !== undefined) setting.minesJackpotPool = Number(req.body.mines_jackpot_pool);
  if (req.body.mines_jackpot_min_bet !== undefined) setting.minesJackpotMinBet = Number(req.body.mines_jackpot_min_bet);
  await setting.save();
  res.json({ success: true, message: 'Mines settings updated!' });
});

export const forceBustMines = asyncHandler(async (req, res) => {
  const game = await MinesGame.findOneAndUpdate(
    { _id: req.params.id, status: 'active' },
    { $set: { status: 'exploded', winAmount: 0 } },
    { new: true }
  );
  if (!game) throw new ApiError(404, 'Active Mines game not found.');
  res.json({ success: true, message: `Game #${game.gameId} force busted!` });
});

export const forceCashoutMines = asyncHandler(async (req, res) => {
  const game = await MinesGame.findOne({ _id: req.params.id, status: 'active' });
  if (!game) throw new ApiError(404, 'Active Mines game not found.');
  const result = await minesExecuteCashout(game, false);
  res.json(result);
});

export const getMinesWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'cashed_out' };
  if (req.query.jackpot === '1' || req.query.jackpot === 'true') filter.isJackpotWin = true;
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ gameId: regex }, { user: { $in: userIds } }];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, jackpotCount, winners] = await Promise.all([
    MinesGame.countDocuments(filter),
    MinesGame.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total_payout: { $sum: '$winAmount' },
          highest_payout: { $max: '$winAmount' },
          top_multiplier: { $max: '$currentMultiplier' },
        },
      },
    ]),
    MinesGame.countDocuments({ ...filter, isJackpotWin: true }),
    MinesGame.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    highest_payout: round2(agg[0]?.highest_payout || 0),
    top_multiplier: round2(agg[0]?.top_multiplier || 0),
    jackpot_winners_count: jackpotCount,
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners: winners.map(formatMinesAdminRow),
  });
});

// ======================== VORTEX ADMIN ========================
const formatVortexAdminRow = (g) => ({
  ...formatVortexGame(g),
  spin_count: Array.isArray(g.spinHistory) ? g.spinHistory.length : 0,
  updated_at: g.updatedAt,
  player: g.user?.name || 'User',
  phone: g.user?.phone || '-',
});

export const getVortexAdmin = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;
  const statusFilter = String(req.query.status || 'all');
  const search = String(req.query.search || '').trim();

  const historyFilter = { status: { $ne: 'active' } };
  if (statusFilter !== 'all') historyFilter.status = statusFilter;
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    historyFilter.$or = [{ gameId: regex }, { user: { $in: userIds } }];
  }

  const [activeGames, totalRecent, recentGames, allStatsAgg] = await Promise.all([
    VortexGame.find({ status: 'active' }).populate('user', 'name phone').sort({ _id: -1 }),
    VortexGame.countDocuments(historyFilter),
    VortexGame.find(historyFilter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
    VortexGame.aggregate([
      {
        $group: {
          _id: null,
          total_games: { $sum: 1 },
          total_wagered: { $sum: '$betAmount' },
          total_paid_out: { $sum: '$winAmount' },
          cashed_out_count: { $sum: { $cond: [{ $eq: ['$status', 'cashed_out'] }, 1, 0] } },
          busted_count: { $sum: { $cond: [{ $eq: ['$status', 'busted'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const totalWagered = round2(allStatsAgg[0]?.total_wagered || 0);
  const totalPaidOut = round2(allStatsAgg[0]?.total_paid_out || 0);
  const netProfit = round2(totalWagered - totalPaidOut);
  const houseMargin = totalWagered > 0 ? round2((netProfit / totalWagered) * 100) : 0;
  const activeLiability = round2(
    activeGames.reduce((s, g) => s + Number(g.remainingBetAmount || g.betAmount || 0) * Number(g.currentMultiplier || 1), 0)
  );

  res.json({
    success: true,
    is_active: setting.isGameActive('vortex'),
    kpis: {
      active_count: activeGames.length,
      active_liability: activeLiability,
      total_wagered: totalWagered,
      total_games_count: Number(allStatsAgg[0]?.total_games || 0),
      net_profit: netProfit,
      house_margin: houseMargin,
      total_paid_out: totalPaidOut,
      cashed_out_count: Number(allStatsAgg[0]?.cashed_out_count || 0),
      busted_count: Number(allStatsAgg[0]?.busted_count || 0),
    },
    active_games: activeGames.map(formatVortexAdminRow),
    recent_games: recentGames.map(formatVortexAdminRow),
    pagination: {
      page,
      per_page: perPage,
      total: totalRecent,
      last_page: Math.max(1, Math.ceil(totalRecent / perPage)),
    },
    settings: {
      vortex_min_bet: setting.vortexMinBet,
      vortex_max_bet: setting.vortexMaxBet,
      vortex_control_mode: setting.vortexControlMode,
      vortex_rigged_rate: setting.vortexRiggedRate,
      vortex_house_edge: setting.vortexHouseEdge,
      vortex_max_multiplier_cap: setting.vortexMaxMultiplierCap,
    },
  });
});

export const updateVortexSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.vortex_min_bet !== undefined) setting.vortexMinBet = Number(req.body.vortex_min_bet);
  if (req.body.vortex_max_bet !== undefined) setting.vortexMaxBet = Number(req.body.vortex_max_bet);
  if (req.body.vortex_control_mode) setting.vortexControlMode = req.body.vortex_control_mode;
  if (req.body.vortex_rigged_rate !== undefined) setting.vortexRiggedRate = Number(req.body.vortex_rigged_rate);
  if (req.body.vortex_house_edge !== undefined) setting.vortexHouseEdge = Number(req.body.vortex_house_edge);
  if (req.body.vortex_max_multiplier_cap !== undefined) setting.vortexMaxMultiplierCap = Number(req.body.vortex_max_multiplier_cap);
  await setting.save();
  res.json({ success: true, message: 'Vortex settings updated!' });
});

export const forceBustVortex = asyncHandler(async (req, res) => {
  const game = await VortexGame.findOne({ _id: req.params.id, status: 'active' });
  if (!game) throw new ApiError(404, 'Active Vortex session not found.');
  game.status = 'busted';
  game.payoutAmount = 0;
  game.winAmount = Number(game.partCashoutAmount || 0);
  await game.save();
  res.json({ success: true, message: `Vortex #${game.gameId} force busted!` });
});

export const forceCashoutVortex = asyncHandler(async (req, res) => {
  const game = await VortexGame.findOne({ _id: req.params.id, status: 'active' });
  if (!game) throw new ApiError(404, 'Active Vortex session not found.');
  const result = await vortexExecuteCashout(game, false);
  res.json(result);
});

export const getVortexWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'cashed_out' };
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ gameId: regex }, { user: { $in: userIds } }];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    VortexGame.countDocuments(filter),
    VortexGame.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total_payout: { $sum: '$winAmount' },
          highest_payout: { $max: '$winAmount' },
          top_multiplier: { $max: '$currentMultiplier' },
        },
      },
    ]),
    VortexGame.find(filter)
      .populate('user', 'name phone')
      .sort({ winAmount: -1, _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    highest_payout: round2(agg[0]?.highest_payout || 0),
    top_multiplier: round2(agg[0]?.top_multiplier || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners: winners.map(formatVortexAdminRow),
  });
});

// ======================== TEEN PATTI ADMIN ========================
export const getTeenPattiAdmin = asyncHandler(async (req, res) => {
  const [current, setting] = await Promise.all([getTpRound(), AdminSetting.getCurrent()]);
  const [activeBets, recentRounds] = await Promise.all([
    TeenPattiBet.find({ roundId: current.round_id }).populate('user', 'name phone').sort({ _id: -1 }),
    TeenPattiRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30),
  ]);

  const pending = activeBets.filter((b) => b.status === 'pending');
  const sumSide = (t) => round2(pending.filter((b) => b.betType === t).reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const totalWagered = round2(pending.reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const betA = sumSide('player_a');
  const betB = sumSide('player_b');
  const betTie = sumSide('tie');
  const betPpa = sumSide('pair_plus_a');
  const betPpb = sumSide('pair_plus_b');

  const oddsP = Number(setting.teenPattiOddsPlayer ?? 1.95);
  const oddsT = Number(setting.teenPattiOddsTie ?? 9.0);
  const payoutA = round2(betA * oddsP);
  const payoutB = round2(betB * oddsP);
  const payoutTie = round2(betTie * oddsT + betA + betB);

  const outcomes = [
    { key: 'player_a', p: payoutA },
    { key: 'player_b', p: payoutB },
    { key: 'tie', p: payoutTie },
  ].sort((x, y) => x.p - y.p);

  res.json({
    success: true,
    is_active: setting.isGameActive('teen_patti'),
    round: current.roundModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    exposure: {
      total_wagered: totalWagered,
      total_bets_count: pending.length,
      bet_a: betA,
      bet_b: betB,
      bet_tie: betTie,
      bet_ppa: betPpa,
      bet_ppb: betPpb,
      payout_if_a: payoutA,
      net_if_a: round2(totalWagered - payoutA),
      payout_if_b: payoutB,
      net_if_b: round2(totalWagered - payoutB),
      payout_if_tie: payoutTie,
      net_if_tie: round2(totalWagered - payoutTie),
      safest_winner: outcomes[0].key,
    },
    active_bets: activeBets,
    recent_rounds: recentRounds,
    settings: {
      teen_patti_min_bet: setting.teenPattiMinBet,
      teen_patti_max_bet: setting.teenPattiMaxBet,
      teen_patti_odds_player: setting.teenPattiOddsPlayer,
      teen_patti_odds_tie: setting.teenPattiOddsTie,
      teen_patti_round_duration: setting.teenPattiRoundDuration,
      teen_patti_control_mode: setting.teenPattiControlMode,
      teen_patti_manual_winner: setting.teenPattiManualWinner,
    },
  });
});

export const setTeenPattiManual = asyncHandler(async (req, res) => {
  const winner = req.body.winner;
  if (!['player_a', 'player_b', 'tie'].includes(winner)) throw new ApiError(422, 'Invalid winner.');
  const setting = await AdminSetting.getCurrent();
  setting.teenPattiControlMode = 'manual_override';
  setting.teenPattiManualWinner = winner;
  await setting.save();

  const current = await getTpRound();
  current.roundModel.isManual = true;
  current.roundModel.manualWinner = winner;
  await current.roundModel.save();

  res.json({ success: true, message: `Teen Patti winner locked to ${winner.toUpperCase()}!` });
});

export const clearTeenPattiManual = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  setting.teenPattiControlMode = 'fair';
  setting.teenPattiManualWinner = null;
  await setting.save();

  const current = await getTpRound();
  current.roundModel.isManual = false;
  current.roundModel.manualWinner = null;
  await current.roundModel.save();

  res.json({ success: true, message: 'Manual lock cleared.' });
});

export const setTeenPattiMode = asyncHandler(async (req, res) => {
  const mode = String(req.body.control_mode ?? req.body.mode ?? '').trim();
  if (!['fair', 'house_trap', 'manual_override'].includes(mode)) {
    throw new ApiError(422, 'Invalid Teen Patti control mode.');
  }
  const setting = await AdminSetting.getCurrent();
  setting.teenPattiControlMode = mode;
  if (mode !== 'manual_override') setting.teenPattiManualWinner = null;
  await setting.save();
  res.json({ success: true, mode, message: `Teen Patti control mode set to ${mode}.` });
});

export const updateTeenPattiSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.teen_patti_min_bet !== undefined) setting.teenPattiMinBet = Number(req.body.teen_patti_min_bet);
  if (req.body.teen_patti_max_bet !== undefined) setting.teenPattiMaxBet = Number(req.body.teen_patti_max_bet);
  if (req.body.teen_patti_odds_player !== undefined) setting.teenPattiOddsPlayer = Number(req.body.teen_patti_odds_player);
  if (req.body.teen_patti_odds_tie !== undefined) setting.teenPattiOddsTie = Number(req.body.teen_patti_odds_tie);
  if (req.body.teen_patti_round_duration !== undefined) setting.teenPattiRoundDuration = Number(req.body.teen_patti_round_duration);
  if (req.body.teen_patti_control_mode) setting.teenPattiControlMode = req.body.teen_patti_control_mode;
  await setting.save();
  res.json({ success: true, message: 'Teen Patti settings updated!' });
});

export const getTeenPattiWinners = asyncHandler(async (req, res) => {
  const filter = { status: 'won' };
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ roundId: regex }, { betType: regex }, { user: { $in: userIds } }];
  }
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    TeenPattiBet.countDocuments(filter),
    TeenPattiBet.aggregate([{ $match: filter }, { $group: { _id: null, total_payout: { $sum: '$winAmount' } } }]),
    TeenPattiBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  const roundIds = [...new Set(winners.map((w) => w.roundId))];
  const rounds = await TeenPattiRound.find({ roundId: { $in: roundIds } }).select('roundId winningRankTitle winner');
  const roundMap = Object.fromEntries(rounds.map((r) => [r.roundId, r]));

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners: winners.map((w) => ({
      ...w.toObject(),
      winning_rank_title: roundMap[w.roundId]?.winningRankTitle || null,
      round_winner: roundMap[w.roundId]?.winner || null,
    })),
  });
});

// ======================== DRAGON TIGER ADMIN ========================
export const getDragonTigerAdmin = asyncHandler(async (req, res) => {
  const [current, setting] = await Promise.all([getDtRound(), AdminSetting.getCurrent()]);
  const [activeBets, recentRounds] = await Promise.all([
    DragonTigerBet.find({ roundId: current.round_id }).populate('user', 'name phone').sort({ _id: -1 }),
    DragonTigerRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(30),
  ]);

  const pending = activeBets.filter((b) => b.status === 'pending');
  const sumBet = (t) => round2(pending.filter((b) => b.betType === t).reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const totalVol = round2(pending.reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const dVol = sumBet('dragon');
  const tVol = sumBet('tiger');
  const tieVol = sumBet('tie');
  const suitedVol = sumBet('suited_tie');
  const sideVol = round2(totalVol - dVol - tVol - tieVol - suitedVol);

  const mainOdds = Number(setting.dragonTigerOddsMain ?? 1.95);
  const tieOdds = Number(setting.dragonTigerOddsTie ?? 9.0);
  const suitedOdds = Number(setting.dragonTigerOddsSuitedTie ?? 50.0);

  const dPayout = round2(dVol * mainOdds);
  const tPayout = round2(tVol * mainOdds);
  const tiePayout = round2(tieVol * tieOdds + suitedVol * suitedOdds + (dVol + tVol) * 0.5);
  const dtRecommended = [
    { key: 'dragon', val: dPayout },
    { key: 'tiger', val: tPayout },
    { key: 'tie', val: tiePayout },
  ].sort((a, b) => a.val - b.val)[0].key;

  res.json({
    success: true,
    is_active: setting.isGameActive('dragon_tiger'),
    round: current.roundModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    exposure: {
      total_volume: totalVol,
      dragon_volume: dVol,
      dragon_payout_liability: dPayout,
      dragon_profit: round2(totalVol - dPayout),
      tiger_volume: tVol,
      tiger_payout_liability: tPayout,
      tiger_profit: round2(totalVol - tPayout),
      tie_volume: tieVol,
      suited_tie_volume: suitedVol,
      tie_payout_liability: tiePayout,
      tie_profit: round2(totalVol - tiePayout),
      side_volume: sideVol,
      recommended_winner: dtRecommended,
    },
    active_bets: activeBets,
    recent_rounds: recentRounds,
    settings: {
      dragon_tiger_min_bet: setting.dragonTigerMinBet,
      dragon_tiger_max_bet: setting.dragonTigerMaxBet,
      dragon_tiger_odds_main: setting.dragonTigerOddsMain,
      dragon_tiger_odds_tie: setting.dragonTigerOddsTie,
      dragon_tiger_odds_suited_tie: setting.dragonTigerOddsSuitedTie,
      dragon_tiger_round_duration: setting.dragonTigerRoundDuration,
      dragon_tiger_control_mode: setting.dragonTigerControlMode,
      dragon_tiger_manual_winner: setting.dragonTigerManualWinner,
    },
  });
});

export const setDragonTigerManual = asyncHandler(async (req, res) => {
  const winner = req.body.winner;
  if (!['dragon', 'tiger', 'tie', 'suited_tie'].includes(winner)) throw new ApiError(422, 'Invalid winner.');
  const setting = await AdminSetting.getCurrent();
  setting.dragonTigerControlMode = 'manual_override';
  setting.dragonTigerManualWinner = winner;
  await setting.save();

  const current = await getDtRound();
  current.roundModel.isManual = true;
  current.roundModel.manualWinner = winner;
  await current.roundModel.save();

  res.json({ success: true, message: `Dragon Tiger winner locked to ${winner.toUpperCase()}!` });
});

export const clearDragonTigerManual = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  setting.dragonTigerControlMode = 'fair';
  setting.dragonTigerManualWinner = null;
  await setting.save();

  const current = await getDtRound();
  current.roundModel.isManual = false;
  current.roundModel.manualWinner = null;
  await current.roundModel.save();

  res.json({ success: true, message: 'Manual lock cleared.' });
});

export const setDragonTigerMode = asyncHandler(async (req, res) => {
  const mode = String(req.body.control_mode ?? req.body.mode ?? '').trim();
  if (!['fair', 'least_liability', 'house_trap', 'manual_override'].includes(mode)) {
    throw new ApiError(422, 'Invalid Dragon Tiger control mode.');
  }
  const setting = await AdminSetting.getCurrent();
  setting.dragonTigerControlMode = mode;
  if (mode !== 'manual_override') setting.dragonTigerManualWinner = null;
  await setting.save();
  res.json({ success: true, mode, message: `Dragon Tiger control mode set to ${mode}.` });
});

export const updateDragonTigerSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.dragon_tiger_min_bet !== undefined) setting.dragonTigerMinBet = Number(req.body.dragon_tiger_min_bet);
  if (req.body.dragon_tiger_max_bet !== undefined) setting.dragonTigerMaxBet = Number(req.body.dragon_tiger_max_bet);
  if (req.body.dragon_tiger_odds_main !== undefined) setting.dragonTigerOddsMain = Number(req.body.dragon_tiger_odds_main);
  if (req.body.dragon_tiger_odds_tie !== undefined) setting.dragonTigerOddsTie = Number(req.body.dragon_tiger_odds_tie);
  if (req.body.dragon_tiger_odds_suited_tie !== undefined) setting.dragonTigerOddsSuitedTie = Number(req.body.dragon_tiger_odds_suited_tie);
  if (req.body.dragon_tiger_round_duration !== undefined) setting.dragonTigerRoundDuration = Number(req.body.dragon_tiger_round_duration);
  if (req.body.dragon_tiger_control_mode) setting.dragonTigerControlMode = req.body.dragon_tiger_control_mode;
  await setting.save();
  res.json({ success: true, message: 'Dragon Tiger settings updated!' });
});

export const getDragonTigerWinners = asyncHandler(async (req, res) => {
  const filter = { status: { $in: ['won', 'refunded'] } };
  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ roundId: regex }, { betType: regex }, { user: { $in: userIds } }];
  }
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  const [totalWinners, agg, winners] = await Promise.all([
    DragonTigerBet.countDocuments(filter),
    DragonTigerBet.aggregate([{ $match: filter }, { $group: { _id: null, total_payout: { $sum: '$winAmount' } } }]),
    DragonTigerBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  const roundIds = [...new Set(winners.map((w) => w.roundId))];
  const rounds = await DragonTigerRound.find({ roundId: { $in: roundIds } }).select('roundId winner dragonCard tigerCard');
  const roundMap = Object.fromEntries(rounds.map((r) => [r.roundId, r]));

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(agg[0]?.total_payout || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners: winners.map((w) => ({
      ...w.toObject(),
      hand_outcome: roundMap[w.roundId]?.winner || null,
      dragon_card: roundMap[w.roundId]?.dragonCard || null,
      tiger_card: roundMap[w.roundId]?.tigerCard || null,
    })),
  });
});

// ======================== ROULETTE ADMIN ========================
export const getRouletteAdmin = asyncHandler(async (req, res) => {
  const [current, setting] = await Promise.all([getRouletteRound(), AdminSetting.getCurrent()]);
  const [activeBets, recentRounds] = await Promise.all([
    RouletteBet.find({ roundId: current.round_id }).populate('user', 'name phone').sort({ _id: -1 }),
    RouletteRound.find({ status: 'completed' }).sort({ _id: -1 }).limit(50),
  ]);

  const totalPool = round2(activeBets.reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const pendingRoulette = activeBets.filter((b) => b.status === 'pending');
  const numberLiabilities = {};
  for (let num = 0; num <= 36; num += 1) {
    let liability = 0;
    for (const b of pendingRoulette) {
      if (doesBetWin(b.betType, b.betValue, num)) {
        liability += Number(b.betAmount || 0) * Number(b.odds || 0);
      }
    }
    numberLiabilities[num] = round2(liability);
  }

  res.json({
    success: true,
    is_active: setting.isGameActive('roulette'),
    total_pool: totalPool,
    number_liabilities: numberLiabilities,
    round: current.roundModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    active_bets: activeBets,
    recent_rounds: recentRounds,
    settings: {
      roulette_min_bet: setting.rouletteMinBet,
      roulette_max_bet: setting.rouletteMaxBet,
      roulette_round_duration: setting.rouletteRoundDuration,
      roulette_control_mode: setting.rouletteControlMode,
      roulette_manual_number: setting.rouletteManualNumber,
      roulette_red_multiplier: setting.rouletteRedMultiplier,
      roulette_black_multiplier: setting.rouletteBlackMultiplier,
      roulette_red_weight: setting.rouletteRedWeight,
      roulette_black_weight: setting.rouletteBlackWeight,
      roulette_green_weight: setting.rouletteGreenWeight,
    },
  });
});

export const setRouletteManualNumber = asyncHandler(async (req, res) => {
  const num = Number(req.body.manual_number);
  if (!Number.isInteger(num) || num < 0 || num > 36) throw new ApiError(422, 'Number must be 0..36.');

  const setting = await AdminSetting.getCurrent();
  setting.rouletteControlMode = 'manual';
  setting.rouletteManualNumber = num;
  await setting.save();

  const current = await getRouletteRound();
  if (current.roundModel.status !== 'completed') {
    current.roundModel.isManual = true;
    current.roundModel.manualNumber = num;
    await current.roundModel.save();
  }

  res.json({ success: true, message: `Roulette number locked to #${num}!` });
});

export const clearRouletteManual = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  setting.rouletteControlMode = 'fair';
  setting.rouletteManualNumber = null;
  await setting.save();

  const current = await getRouletteRound();
  if (current.roundModel.status !== 'completed') {
    current.roundModel.isManual = false;
    current.roundModel.manualNumber = null;
    await current.roundModel.save();
  }

  res.json({ success: true, message: 'Roulette manual lock cleared.' });
});

export const updateRouletteSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.roulette_min_bet !== undefined) setting.rouletteMinBet = Number(req.body.roulette_min_bet);
  if (req.body.roulette_max_bet !== undefined) setting.rouletteMaxBet = Number(req.body.roulette_max_bet);
  if (req.body.roulette_round_duration !== undefined) setting.rouletteRoundDuration = Number(req.body.roulette_round_duration);
  if (req.body.roulette_control_mode) setting.rouletteControlMode = req.body.roulette_control_mode;
  if (req.body.roulette_red_multiplier !== undefined) setting.rouletteRedMultiplier = Number(req.body.roulette_red_multiplier);
  if (req.body.roulette_black_multiplier !== undefined) setting.rouletteBlackMultiplier = Number(req.body.roulette_black_multiplier);
  if (req.body.roulette_red_weight !== undefined) setting.rouletteRedWeight = Number(req.body.roulette_red_weight);
  if (req.body.roulette_black_weight !== undefined) setting.rouletteBlackWeight = Number(req.body.roulette_black_weight);
  if (req.body.roulette_green_weight !== undefined) setting.rouletteGreenWeight = Number(req.body.roulette_green_weight);
  await setting.save();
  res.json({ success: true, message: 'Roulette settings updated!' });
});

// ======================== HORSE RACING ADMIN ========================
export const getHorseRacingAdmin = asyncHandler(async (req, res) => {
  const [current, setting] = await Promise.all([getHrRound(), AdminSetting.getCurrent()]);
  const historySearch = String(req.query.history_search || '').trim();
  const historyWinner = req.query.history_winner ? Number(req.query.history_winner) : null;

  const roundFilter = { status: 'completed' };
  if (historySearch) {
    roundFilter.roundId = new RegExp(historySearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (historyWinner && [1, 2, 3, 4, 5, 6].includes(historyWinner)) {
    roundFilter.winnerHorseId = historyWinner;
  }

  const [activeBets, recentRounds] = await Promise.all([
    HorseRaceBet.find({ roundId: current.round_id }).populate('user', 'name phone').sort({ _id: -1 }),
    HorseRaceRound.find(roundFilter).sort({ _id: -1 }).limit(50),
  ]);

  const totalPool = round2(activeBets.reduce((s, b) => s + Number(b.betAmount || 0), 0));
  const pending = activeBets.filter((b) => b.status === 'pending');

  const runnerLiabilities = (current.roundModel.horsesData || []).map((h) => {
    const hBets = pending.filter((b) => Number(b.horseId) === Number(h.id));
    const wagered = round2(hBets.reduce((s, b) => s + Number(b.betAmount || 0), 0));
    const liability = round2(
      hBets.reduce((s, b) => s + Number(b.betAmount || 0) * Number(b.odds || h.win_odds || 2), 0)
    );
    return {
      horse_id: h.id,
      horse_name: h.name,
      jockey: h.jockey,
      silk_color: h.silk_color,
      win_odds: h.win_odds,
      place_odds: h.place_odds,
      show_odds: h.show_odds,
      bets_count: hBets.length,
      wagered,
      projected_liability: liability,
      house_profit: round2(totalPool - liability),
    };
  });

  res.json({
    success: true,
    is_active: setting.isGameActive('horse_racing'),
    total_pool: totalPool,
    runner_liabilities: runnerLiabilities,
    round: current.roundModel,
    remaining_seconds: current.remaining_seconds,
    is_locked: current.is_locked,
    active_bets: activeBets,
    recent_rounds: recentRounds,
    settings: {
      horse_racing_min_bet: setting.horseRacingMinBet,
      horse_racing_max_bet: setting.horseRacingMaxBet,
      horse_racing_round_duration: setting.horseRacingRoundDuration,
      horse_racing_control_mode: setting.horseRacingControlMode,
      horse_racing_manual_winner: setting.horseRacingManualWinner,
    },
  });
});

export const setHorseRacingManual = asyncHandler(async (req, res) => {
  const horseId = Number(req.body.winner_horse_id ?? req.body.manual_winner_id);
  if (![1, 2, 3, 4, 5, 6].includes(horseId)) throw new ApiError(422, 'Horse ID must be 1..6.');
  const setting = await AdminSetting.getCurrent();
  setting.horseRacingControlMode = 'manual';
  setting.horseRacingManualWinner = horseId;
  await setting.save();

  const current = await getHrRound();
  if (current.roundModel.status !== 'completed') {
    current.roundModel.isManual = true;
    current.roundModel.manualWinnerId = horseId;
    await current.roundModel.save();
  }
  res.json({ success: true, message: `Horse Racing winner locked to Gate #${horseId}!` });
});

export const clearHorseRacingManual = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  setting.horseRacingControlMode = 'fair';
  setting.horseRacingManualWinner = null;
  await setting.save();

  const current = await getHrRound();
  if (current.roundModel.status !== 'completed') {
    current.roundModel.isManual = false;
    current.roundModel.manualWinnerId = null;
    await current.roundModel.save();
  }
  res.json({ success: true, message: 'Horse Racing manual lock cleared.' });
});

export const updateHorseRacingSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  if (req.body.horse_racing_min_bet !== undefined) setting.horseRacingMinBet = Number(req.body.horse_racing_min_bet);
  if (req.body.horse_racing_max_bet !== undefined) setting.horseRacingMaxBet = Number(req.body.horse_racing_max_bet);
  if (req.body.horse_racing_round_duration !== undefined) setting.horseRacingRoundDuration = Number(req.body.horse_racing_round_duration);
  if (req.body.horse_racing_control_mode) setting.horseRacingControlMode = req.body.horse_racing_control_mode;
  await setting.save();
  res.json({ success: true, message: 'Horse Racing settings updated!' });
});

export const getHorseRacingWinners = asyncHandler(async (req, res) => {
  const { dateStr: todayStr } = getIstParts();
  const todayStart = istMidnightUtc(todayStr);
  const filter = { status: 'won' };

  const quickFilter = String(req.query.quick_filter || '');
  if (quickFilter === 'today') {
    filter.createdAt = { $gte: todayStart };
  } else if (quickFilter === 'yesterday') {
    const yStart = new Date(todayStart.getTime() - 86400000);
    filter.createdAt = { $gte: yStart, $lt: todayStart };
  } else if (quickFilter === '7days' || quickFilter === 'last_7_days') {
    filter.createdAt = { $gte: new Date(todayStart.getTime() - 6 * 86400000) };
  } else if (quickFilter === 'month' || quickFilter === 'this_month') {
    filter.createdAt = { $gte: new Date(todayStart.getTime() - 29 * 86400000) };
  } else if (req.query.date) {
    const dStart = istMidnightUtc(String(req.query.date));
    filter.createdAt = { $gte: dStart, $lt: new Date(dStart.getTime() + 86400000) };
  } else if (req.query.date_from || req.query.date_to) {
    filter.createdAt = {};
    if (req.query.date_from) filter.createdAt.$gte = istMidnightUtc(String(req.query.date_from));
    if (req.query.date_to) filter.createdAt.$lt = new Date(istMidnightUtc(String(req.query.date_to)).getTime() + 86400000);
  }

  if (req.query.horse_id && [1, 2, 3, 4, 5, 6].includes(Number(req.query.horse_id))) {
    filter.horseId = Number(req.query.horse_id);
  }
  if (req.query.bet_type && ['win', 'place', 'show'].includes(req.query.bet_type)) {
    filter.betType = req.query.bet_type;
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    const { regex, userIds } = await findMatchingUserIds(search);
    filter.$or = [{ roundId: regex }, { horseName: regex }, { user: { $in: userIds } }];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = [25, 50, 100].includes(Number(req.query.per_page)) ? Number(req.query.per_page) : 25;

  const [totalWinners, filteredAgg, allTimeAgg, todayAgg, winners] = await Promise.all([
    HorseRaceBet.countDocuments(filter),
    HorseRaceBet.aggregate([
      { $match: filter },
      { $group: { _id: null, total_payout: { $sum: '$winAmount' }, total_wagered: { $sum: '$betAmount' } } },
    ]),
    HorseRaceBet.aggregate([
      { $match: { status: 'won' } },
      { $group: { _id: null, count: { $sum: 1 }, payout: { $sum: '$winAmount' } } },
    ]),
    HorseRaceBet.aggregate([
      { $match: { status: 'won', createdAt: { $gte: todayStart } } },
      { $group: { _id: null, count: { $sum: 1 }, payout: { $sum: '$winAmount' } } },
    ]),
    HorseRaceBet.find(filter)
      .populate('user', 'name phone')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    total_winners: totalWinners,
    total_payout: round2(filteredAgg[0]?.total_payout || 0),
    total_wagered: round2(filteredAgg[0]?.total_wagered || 0),
    total_net_profit: round2(Number(filteredAgg[0]?.total_payout || 0) - Number(filteredAgg[0]?.total_wagered || 0)),
    all_time_winners: Number(allTimeAgg[0]?.count || 0),
    all_time_payout: round2(allTimeAgg[0]?.payout || 0),
    today_winners: Number(todayAgg[0]?.count || 0),
    today_payout: round2(todayAgg[0]?.payout || 0),
    pagination: {
      page,
      per_page: perPage,
      total: totalWinners,
      last_page: Math.max(1, Math.ceil(totalWinners / perPage)),
    },
    winners,
  });
});

// ======================== CRICKET ADMIN ========================
export const getCricketAdmin = asyncHandler(async (req, res) => {
  await syncMatches(false);
  const [setting, matches] = await Promise.all([
    AdminSetting.getCurrent(),
    SportsMatch.find().sort({ isLive: -1, _id: -1 }).limit(20),
  ]);

  const hydrated = await Promise.all(
    matches.map(async (m) => {
      const markets = await SportsMarket.find({ match: m._id }).sort({ _id: 1 });
      const withRunners = await Promise.all(
        markets.map(async (mk) => ({
          id: String(mk._id),
          market_name: mk.marketName,
          market_type: mk.marketType,
          status: mk.status,
          runners: await SportsRunner.find({ market: mk._id }).select('runnerName backOdds layOdds status'),
        }))
      );
      return {
        id: String(m._id),
        title: m.title,
        status: m.status,
        score_team_a: m.scoreTeamA,
        score_team_b: m.scoreTeamB,
        markets: withRunners,
      };
    })
  );
  res.json({ success: true, is_active: setting.isGameActive('cricket'), matches: hydrated });
});

export const adminTestCricketApi = asyncHandler(async (req, res) => {
  const result = await testApiConnection();
  res.json(result);
});

export const adminSyncCricketApi = asyncHandler(async (req, res) => {
  const count = await syncMatches(true);
  res.json({ success: true, synced_count: count, message: `Synced ${count} matches!` });
});

export const adminSettleCricketMarket = asyncHandler(async (req, res) => {
  const { market_id: marketId, winning_runner_id: winningRunnerId } = req.body;
  const result = await settleMarket(marketId, winningRunnerId);
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});
