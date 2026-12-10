import AdminSetting from '../models/AdminSetting.js';
import AndarBaharBet from '../models/AndarBaharBet.js';
import AviatorBet from '../models/AviatorBet.js';
import AviatorRound from '../models/AviatorRound.js';
import Bet from '../models/Bet.js';
import DragonTigerBet from '../models/DragonTigerBet.js';
import GameSlot from '../models/GameSlot.js';
import HorseRaceBet from '../models/HorseRaceBet.js';
import HorseRaceRound from '../models/HorseRaceRound.js';
import MinesGame from '../models/MinesGame.js';
import Result, { SLOT_KEYS } from '../models/Result.js';
import RouletteBet from '../models/RouletteBet.js';
import RouletteRound from '../models/RouletteRound.js';
import SportsBet from '../models/SportsBet.js';
import TeenPattiBet from '../models/TeenPattiBet.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import VortexGame from '../models/VortexGame.js';
import WingoBet from '../models/WingoBet.js';
import {
  generate10Numbers,
  getSlotScheduleStatus,
  publishResultAndProcessPayouts,
} from '../services/lotteryEngine.js';
import { getCurrentPeriod as getWingoPeriod } from '../services/wingoEngine.js';
import { getIstParts, istDateTimeToUtc, round2 } from '../utils/istTime.js';
import { getRoundPlayersCount } from '../utils/roundCrowd.js';
import asyncHandler from '../utils/asyncHandler.js';

const maskPlayer = (user) => {
  if (!user?.name) return 'Player***';
  const n = user.name;
  return n.length <= 2 ? `${n}***` : `${n.slice(0, 2)}***${n.slice(-1)}`;
};

const fmtIstTime12 = (date) =>
  new Date(date).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).toUpperCase();

const fmtFullDate = (dateStr) => {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const shuffleArr = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

export const getLobby = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const statuses = setting.getGameStatusesObject();

  const [wingo30, lotterySchedule, avWins, wgWins, lotWins, mnWins, hrWins] = await Promise.all([
    getWingoPeriod('30s'),
    getSlotScheduleStatus(),
    AviatorBet.find({ status: 'cashed_out', winAmount: { $gt: 0 } }).populate('user', 'name').sort({ _id: -1 }).limit(8),
    WingoBet.find({ status: 'won', winAmount: { $gt: 0 } }).populate('user', 'name').sort({ _id: -1 }).limit(8),
    Bet.find({ status: 'won', winAmount: { $gt: 0 } }).populate('user', 'name').sort({ _id: -1 }).limit(6),
    MinesGame.find({ status: 'cashed_out', winAmount: { $gt: 0 } }).populate('user', 'name').sort({ _id: -1 }).limit(6),
    HorseRaceBet.find({ status: 'won', winAmount: { $gt: 0 } }).populate('user', 'name').sort({ _id: -1 }).limit(6),
  ]);

  const recentWinners = [
    ...avWins.map((b) => ({ user: maskPlayer(b.user), player: maskPlayer(b.user), game: 'Aviator', amount: Number(b.winAmount) })),
    ...wgWins.map((b) => ({ user: maskPlayer(b.user), player: maskPlayer(b.user), game: 'WinGo', amount: Number(b.winAmount) })),
    ...lotWins.map((b) => ({ user: maskPlayer(b.user), player: maskPlayer(b.user), game: 'Lottery', amount: Number(b.winAmount) })),
    ...mnWins.map((b) => ({ user: maskPlayer(b.user), player: maskPlayer(b.user), game: 'Mines', amount: Number(b.winAmount) })),
    ...hrWins.map((b) => ({ user: maskPlayer(b.user), player: maskPlayer(b.user), game: 'Horse Racing', amount: Number(b.winAmount) })),
  ];

  const fillerNames = ['Ra***7', 'An***2', 'Vi***9', 'Pr***4', 'Su***1', 'Ka***8', 'De***5', 'Ro***3', 'Mo***6', 'Ar***0'];
  const fillerGames = ['Aviator', 'WinGo', 'Mines', 'Vortex', 'Andar Bahar', 'Lottery', 'Roulette', 'Teen Patti', 'Dragon Tiger', 'Horse Racing'];
  const fillerAmounts = [240, 580, 1250, 3400, 890, 420, 1950, 760, 4600, 1520];
  while (recentWinners.length < 30) {
    const idx = recentWinners.length;
    const nm = fillerNames[idx % fillerNames.length];
    recentWinners.push({
      user: nm,
      player: nm,
      game: fillerGames[idx % fillerGames.length],
      amount: fillerAmounts[idx % fillerAmounts.length],
    });
  }

  const catalog = [
    { code: 'aviator', name: 'Aviator Crash', category: 'crash', path: '/aviator', badge: 'HOT 100X', desc: 'Fly & Cashout before plane flies away', active: statuses.aviator },
    { code: 'wingo', name: 'WinGo Color', category: 'lottery', path: '/wingo', badge: '30S / 1M', desc: 'Color, Number & Big/Small fast rounds', active: statuses.wingo },
    { code: 'mines', name: 'Mines 5x5', category: 'crash', path: '/mines', badge: '97% RTP', desc: 'Uncover gold coins & dodge hidden mines', active: statuses.mines },
    { code: 'vortex', name: 'Vortex Wheel', category: 'crash', path: '/vortex', badge: 'UP TO 200X', desc: '3 concentric rings with 50% part cashout', active: statuses.vortex },
    { code: 'lottery', name: '2-Digit Lottery', category: 'lottery', path: '/lottery', badge: '90X PAYOUT', desc: 'Hourly XA–XJ 2-digit lucky draw', active: statuses.lottery },
    { code: 'andar_bahar', name: 'Andar Bahar', category: 'casino', path: '/andar-bahar', badge: 'LIVE DEAL', desc: 'Classic Joker card match + range bets', active: statuses.andar_bahar },
    { code: 'teen_patti', name: '20-20 Teen Patti', category: 'casino', path: '/teen-patti', badge: 'PAIR+ 40X', desc: 'Player A vs Player B 3-card showdown', active: statuses.teen_patti },
    { code: 'dragon_tiger', name: 'Dragon Tiger', category: 'casino', path: '/dragon-tiger', badge: '50X SUITED', desc: 'Fast 1-card battle with 12 side bets', active: statuses.dragon_tiger },
    { code: 'roulette', name: 'European Roulette', category: 'casino', path: '/roulette', badge: '36X', desc: '37-pocket wheel with custom multipliers', active: statuses.roulette },
    { code: 'horse_racing', name: 'Horse Racing Derby', category: 'sports', path: '/horse-racing', badge: 'LIVE TRACK', desc: '6-gate 1000m turf derby Win/Place/Show', active: statuses.horse_racing },
    { code: 'cricket', name: 'Cricket Exchange', category: 'sports', path: '/sports/cricket', badge: 'BACK & LAY', desc: 'Live matches, next-ball & session markets', active: statuses.cricket },
  ];

  const roundBucket = Math.floor(Date.now() / 30000);
  const roundPlayers = {
    lottery: getRoundPlayersCount('lottery', lotterySchedule.nextUpcomingSlot?.slot_time || roundBucket),
    wingo: getRoundPlayersCount('wingo', wingo30.period_id),
    andar_bahar: getRoundPlayersCount('andar_bahar', roundBucket),
    teen_patti: getRoundPlayersCount('teen_patti', roundBucket),
    dragon_tiger: getRoundPlayersCount('dragon_tiger', roundBucket),
    roulette: getRoundPlayersCount('roulette', roundBucket),
    aviator: getRoundPlayersCount('aviator', roundBucket),
    mines: getRoundPlayersCount('mines', roundBucket),
    vortex: getRoundPlayersCount('vortex', roundBucket),
    cricket: getRoundPlayersCount('cricket', roundBucket),
    horse_racing: getRoundPlayersCount('horse_racing', roundBucket),
  };

  res.json({
    success: true,
    site_name: setting.siteName || 'S16B',
    support_email: setting.supportEmail,
    games: catalog,
    round_players: roundPlayers,
    wingo_preview: {
      period_id: wingo30.period_id,
      remaining_seconds: wingo30.remaining_seconds,
    },
    lottery_preview: {
      next_slot: lotterySchedule.nextUpcomingSlot?.slot_time || null,
      current_slot: lotterySchedule.currentPublishedSlot?.slot_time || null,
    },
    recent_winners: shuffleArr(recentWinners),
  });
});

export const getLotteryLiveStatus = asyncHandler(async (req, res) => {
  const schedule = await getSlotScheduleStatus();
  const setting = await AdminSetting.getCurrent();
  const pub = schedule.currentPublishedSlot;

  let publishedResult = null;
  if (pub) {
    publishedResult = await Result.findOne({ resultDate: pub.result_date, slotTime: pub.slot_time });
    if (!publishedResult && pub.is_generated) {
      publishedResult = await publishResultAndProcessPayouts(pub.slot_time, pub.result_date);
    }
  }

  const next = schedule.nextUpcomingSlot;
  const secondsRemaining = next
    ? Math.max(0, Math.floor((next.gen_datetime.getTime() - schedule.now.getTime()) / 1000))
    : 0;

  res.json({
    success: true,
    currentTime: schedule.nowIst.toISOString().slice(11, 19),
    currentDate: schedule.todayStr,
    lockMinutes: schedule.lockMinutes,
    win_multiplier: Number(setting.winMultiplier ?? 90),
    min_bet: Number(setting.lotteryMinBet ?? 10),
    max_bet: Number(setting.lotteryMaxBet ?? 10000),
    round_players_count: getRoundPlayersCount('lottery', `${schedule.todayStr}:${next?.slot_time || pub?.slot_time || 'slot'}`),
    currentPublishedSlot: pub
      ? {
          slot_time: pub.slot_time,
          date: pub.result_date,
          numbers: publishedResult ? publishedResult.getNumbersArray() : generate10Numbers(pub.result_date, pub.slot_time),
        }
      : null,
    nextUpcomingSlot: next
      ? {
          slot_time: next.slot_time,
          gen_time: fmtIstTime12(next.gen_datetime),
          result_date: next.result_date,
          secondsRemaining,
          is_betting_open: next.is_betting_open,
        }
      : null,
    slots_today: schedule.allSlotsToday.map((s) => ({
      slot_time: s.slot_time,
      is_generated: s.is_generated,
      is_betting_open: s.is_betting_open,
    })),
    balance: req.user ? Number(req.user.balance) : 0,
  });
});

export const getLotteryHistory = asyncHandler(async (req, res) => {
  const { dateStr: todayStr } = getIstParts();
  const dateStr = req.query.date ? String(req.query.date) : todayStr;
  await GameSlot.ensureDefaults();
  const slots = await GameSlot.find({ isActive: true }).sort({ displayOrder: 1 });
  const dbResults = await Result.find({ resultDate: dateStr });
  const bySlot = new Map(dbResults.map((r) => [r.slotTime, r]));
  const now = new Date();
  const setting = await AdminSetting.getCurrent();
  const lockMinutes = Number(setting.bettingLockMinutes ?? 2);
  const fullDate = fmtFullDate(dateStr);

  const rows = slots.map((s) => {
    const existing = bySlot.get(s.slotTime);
    if (existing && existing.status === 'published') {
      return {
        date: dateStr,
        fullDate,
        slot_time: s.slotTime,
        time: s.slotTime,
        status: 'published',
        numbers: existing.getNumbersArray(),
      };
    }

    const slotDt = istDateTimeToUtc(dateStr, s.slotTime);
    const genDt = new Date(slotDt.getTime() - lockMinutes * 60000);
    if (dateStr < todayStr || now >= genDt) {
      return {
        date: dateStr,
        fullDate,
        slot_time: s.slotTime,
        time: s.slotTime,
        status: 'published',
        numbers: generate10Numbers(dateStr, s.slotTime),
      };
    }

    const pending = {};
    for (const k of SLOT_KEYS) pending[k] = '-';
    return {
      date: dateStr,
      fullDate,
      slot_time: s.slotTime,
      time: s.slotTime,
      status: 'pending',
      numbers: pending,
    };
  });

  res.json({ success: true, date: dateStr, fullDate, rows });
});

export const placeLotteryBet = asyncHandler(async (req, res) => {
  const { slot_time: slotTime, slot_key: slotKey, chosen_number: chosenNumber, amount } = req.body;
  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.lotteryMinBet ?? 10);
  const maxBet = Number(setting.lotteryMaxBet ?? 10000);
  const stake = round2(amount);

  if (!SLOT_KEYS.includes(slotKey)) {
    return res.status(422).json({ success: false, message: 'Invalid slot key (XA–XJ).' });
  }
  if (!/^\d{2}$/.test(String(chosenNumber))) {
    return res.status(422).json({ success: false, message: 'Chosen number must be 2 digits (00–99).' });
  }
  if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
    return res.status(422).json({ success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` });
  }

  const slot = await GameSlot.findOne({ slotTime, isActive: true });
  if (!slot) {
    return res.status(422).json({ success: false, message: 'Selected slot not found or inactive.' });
  }

  const { dateStr } = getIstParts();
  const lockMinutes = Number(setting.bettingLockMinutes ?? 2);
  const slotDt = istDateTimeToUtc(dateStr, slotTime);
  const cutoff = new Date(slotDt.getTime() - lockMinutes * 60000);
  if (new Date() >= cutoff) {
    return res.status(422).json({ success: false, message: 'Betting closed for this slot.' });
  }

  const updatedUser = await User.findOneAndUpdate(
    { _id: req.user._id, balance: { $gte: stake } },
    { $inc: { balance: -stake } },
    { new: true }
  );
  if (!updatedUser) {
    return res.status(422).json({ success: false, message: 'Insufficient wallet balance.' });
  }

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter + stake);

  await Transaction.create({
    user: updatedUser._id,
    type: 'bet_placed',
    amount: stake,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `Lottery bet ₹${stake} on ${slotTime} ${slotKey}:${chosenNumber}`,
  });

  const bet = await Bet.create({
    user: updatedUser._id,
    resultDate: dateStr,
    slotTime,
    slotKey,
    chosenNumber: String(chosenNumber),
    amount: stake,
    winMultiplier: Number(setting.winMultiplier ?? 90),
  });

  return res.json({
    success: true,
    message: `Bet of ₹${stake} placed on ${slotKey} #${chosenNumber}!`,
    new_balance: balanceAfter,
    bet_id: String(bet._id),
  });
});

const aggSum = async (Model, match, stakeField, winField) => {
  const [res] = await Model.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        wagered: { $sum: `$${stakeField}` },
        won: { $sum: `$${winField}` },
      },
    },
  ]);
  return {
    count: Number(res?.count || 0),
    wagered: Number(res?.wagered || 0),
    won: Number(res?.won || 0),
  };
};

export const getUnifiedMyBets = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const gameFilter = String(req.query.game || 'all').toLowerCase();
  const statusFilter = String(req.query.status || 'all').toLowerCase();
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const perPage = 20;

  const baseMatch = { user: userId };

  // Global DB-wide counts & financial stats across all 11 games
  const [
    lotStat,
    wgStat,
    abStat,
    avStat,
    mnStat,
    vxStat,
    tpStat,
    dtStat,
    roStat,
    hrStat,
    crStat,
  ] = await Promise.all([
    aggSum(Bet, baseMatch, 'amount', 'winAmount'),
    aggSum(WingoBet, baseMatch, 'amount', 'winAmount'),
    aggSum(AndarBaharBet, baseMatch, 'amount', 'winAmount'),
    aggSum(AviatorBet, baseMatch, 'amount', 'winAmount'),
    aggSum(MinesGame, baseMatch, 'betAmount', 'winAmount'),
    aggSum(VortexGame, baseMatch, 'betAmount', 'winAmount'),
    aggSum(TeenPattiBet, baseMatch, 'betAmount', 'winAmount'),
    aggSum(DragonTigerBet, baseMatch, 'betAmount', 'winAmount'),
    aggSum(RouletteBet, baseMatch, 'betAmount', 'winAmount'),
    aggSum(HorseRaceBet, baseMatch, 'betAmount', 'winAmount'),
    aggSum(SportsBet, baseMatch, 'stake', 'winAmount'),
  ]);

  const globalTotalBets =
    lotStat.count +
    wgStat.count +
    abStat.count +
    avStat.count +
    mnStat.count +
    vxStat.count +
    tpStat.count +
    dtStat.count +
    roStat.count +
    hrStat.count +
    crStat.count;
  const globalWagered = round2(
    lotStat.wagered +
      wgStat.wagered +
      abStat.wagered +
      avStat.wagered +
      mnStat.wagered +
      vxStat.wagered +
      tpStat.wagered +
      dtStat.wagered +
      roStat.wagered +
      hrStat.wagered +
      crStat.wagered
  );
  const globalWon = round2(
    lotStat.won +
      wgStat.won +
      abStat.won +
      avStat.won +
      mnStat.won +
      vxStat.won +
      tpStat.won +
      dtStat.won +
      roStat.won +
      hrStat.won +
      crStat.won
  );

  // Determine which collections to load for the active gameFilter
  const fetchAll = gameFilter === 'all';
  const fetchLimit = page * perPage + 100;
  const wantWingoType = gameFilter.startsWith('wingo_') ? gameFilter.replace('wingo_', '') : null;

  const [lot, wg, ab, av, mn, vx, tp, dt, ro, hr, cr] = await Promise.all([
    fetchAll || gameFilter === 'lottery' ? Bet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'wingo' || wantWingoType
      ? WingoBet.find({ ...baseMatch, ...(wantWingoType ? { gameType: wantWingoType } : {}) })
          .sort({ _id: -1 })
          .limit(fetchLimit)
      : [],
    fetchAll || gameFilter === 'andar_bahar' ? AndarBaharBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'aviator' ? AviatorBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'mines' ? MinesGame.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'vortex' ? VortexGame.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'teen_patti' ? TeenPattiBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'dragon_tiger' ? DragonTigerBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'roulette' ? RouletteBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'horse_racing' ? HorseRaceBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
    fetchAll || gameFilter === 'cricket' ? SportsBet.find(baseMatch).sort({ _id: -1 }).limit(fetchLimit) : [],
  ]);

  // Lookup round info for Aviator, Roulette, and Horse Racing bets on the fetched set
  const [avRounds, roRounds, hrRounds] = await Promise.all([
    av.length ? AviatorRound.find({ roundId: { $in: av.map((b) => b.roundId) } }).select('roundId crashMultiplier') : [],
    ro.length ? RouletteRound.find({ roundId: { $in: ro.map((b) => b.roundId) } }).select('roundId winningNumber winningColor') : [],
    hr.length ? HorseRaceRound.find({ roundId: { $in: hr.map((b) => b.roundId) } }).select('roundId firstPlaceHorse secondPlaceHorse thirdPlaceHorse') : [],
  ]);
  const avRoundMap = new Map(avRounds.map((r) => [r.roundId, r]));
  const roRoundMap = new Map(roRounds.map((r) => [r.roundId, r]));
  const hrRoundMap = new Map(hrRounds.map((r) => [r.roundId, r]));

  let rows = [
    ...lot.map((b) => ({
      id: `lot_${b._id}`,
      bet_code: `#LOT-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'lottery',
      game_label: '2-Digit Lottery',
      round_id: `${b.resultDate} ${b.slotTime}`,
      detail: `${b.slotKey}: #${b.chosenNumber}`,
      multiplier: `${Number(b.winMultiplier || 90)}x`,
      amount: Number(b.amount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: { result_date: b.resultDate, slot_time: b.slotTime, slot_key: b.slotKey, chosen_number: b.chosenNumber },
    })),
    ...wg.map((b) => ({
      id: `wg_${b._id}`,
      bet_code: `#WGO-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'wingo',
      game_label: `WinGo ${b.gameType}`,
      round_id: b.periodId,
      detail: `${b.betType}: ${b.betSelection}`,
      multiplier: b.multiplier ? `${b.multiplier}x` : '-',
      amount: Number(b.amount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: { game_type: b.gameType, bet_type: b.betType, bet_selection: b.betSelection, unit_price: b.unitPrice, mult: b.multiplier },
    })),
    ...ab.map((b) => ({
      id: `ab_${b._id}`,
      bet_code: `#AB-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'andar_bahar',
      game_label: 'Andar Bahar',
      round_id: b.roundId,
      detail: `${b.betType}: ${b.betSelection}`,
      multiplier: b.odds ? `${Number(b.odds).toFixed(2)}x` : '-',
      amount: Number(b.amount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: { bet_type: b.betType, bet_selection: b.betSelection },
    })),
    ...av.map((b) => {
      const rr = avRoundMap.get(b.roundId);
      return {
        id: `av_${b._id}`,
        bet_code: `#AV-${String(b._id).slice(-6).toUpperCase()}`,
        game: 'aviator',
        game_label: 'Aviator',
        round_id: b.roundId,
        detail: `Slot ${b.betSlot} (${b.cashoutMultiplier ? `${Number(b.cashoutMultiplier).toFixed(2)}x` : 'Flight'})`,
        multiplier: b.cashoutMultiplier ? `${Number(b.cashoutMultiplier).toFixed(2)}x` : '-',
        amount: Number(b.amount || 0),
        win_amount: Number(b.winAmount || 0),
        commission_amount: Number(b.commissionAmount || 0),
        status: b.status === 'lost' ? 'crashed' : b.status,
        created_at: b.createdAt,
        meta: {
          bet_slot: b.betSlot,
          auto_cashout: b.autoCashout,
          cashout_multiplier: b.cashoutMultiplier,
          round_crash_multiplier: rr?.crashMultiplier || null,
          cashed_out_at: b.cashedOutAt,
        },
      };
    }),
    ...mn.map((b) => ({
      id: `mn_${b._id}`,
      bet_code: `#MN-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'mines',
      game_label: 'Mines 5x5',
      round_id: b.gameId,
      detail: `${b.minesCount} mines, ${b.currentStep} coins`,
      multiplier: b.currentMultiplier ? `${Number(b.currentMultiplier).toFixed(2)}x` : '-',
      amount: Number(b.betAmount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: {
        mines_count: b.minesCount,
        revealed_count: b.currentStep,
        is_jackpot_win: b.isJackpotWin,
        jackpot_win_amount: b.jackpotWinAmount,
      },
    })),
    ...vx.map((b) => ({
      id: `vx_${b._id}`,
      bet_code: `#VTX-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'vortex',
      game_label: 'Vortex Wheel',
      round_id: b.gameId,
      detail: `Ring ${b.currentRing} (${Number(b.currentMultiplier || 1).toFixed(2)}x)`,
      multiplier: `${Number(b.currentMultiplier || 1).toFixed(2)}x`,
      amount: Number(b.betAmount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: {
        current_ring: b.currentRing,
        spin_count: b.spinHistory?.length || 0,
        part_cashed_out: b.partCashedOut,
        part_cashout_amount: b.partCashoutAmount,
      },
    })),
    ...tp.map((b) => ({
      id: `tp_${b._id}`,
      bet_code: `#TP-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'teen_patti',
      game_label: 'Teen Patti',
      round_id: b.roundId,
      detail: String(b.betType || '').replace('_', ' ').toUpperCase(),
      multiplier: b.odds ? `${Number(b.odds).toFixed(2)}x` : '-',
      amount: Number(b.betAmount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: { bet_type: b.betType },
    })),
    ...dt.map((b) => ({
      id: `dt_${b._id}`,
      bet_code: `#DT-${String(b._id).slice(-6).toUpperCase()}`,
      game: 'dragon_tiger',
      game_label: 'Dragon Tiger',
      round_id: b.roundId,
      detail: String(b.betType || '').replace('_', ' ').toUpperCase(),
      multiplier: b.odds ? `${Number(b.odds).toFixed(2)}x` : '-',
      amount: Number(b.betAmount || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: { bet_type: b.betType },
    })),
    ...ro.map((b) => {
      const rr = roRoundMap.get(b.roundId);
      return {
        id: `ro_${b._id}`,
        bet_code: `#ROU-${String(b._id).slice(-6).toUpperCase()}`,
        game: 'roulette',
        game_label: 'Roulette',
        round_id: b.roundId,
        detail: `${b.betType}: ${b.betValue}`,
        multiplier: b.odds ? `${Number(b.odds).toFixed(1)}x` : '-',
        amount: Number(b.betAmount || 0),
        win_amount: Number(b.winAmount || 0),
        commission_amount: Number(b.commissionAmount || 0),
        status: b.status,
        created_at: b.createdAt,
        meta: {
          bet_type: b.betType,
          bet_value: b.betValue,
          winning_number: rr?.winningNumber ?? null,
          winning_color: rr?.winningColor ?? null,
        },
      };
    }),
    ...hr.map((b) => {
      const rr = hrRoundMap.get(b.roundId);
      return {
        id: `hr_${b._id}`,
        bet_code: `#HR-${String(b._id).slice(-6).toUpperCase()}`,
        game: 'horse_racing',
        game_label: 'Horse Racing',
        round_id: b.roundId,
        detail: `#${b.horseId} ${b.horseName} (${String(b.betType || '').toUpperCase()})`,
        multiplier: b.odds ? `${Number(b.odds).toFixed(2)}x` : '-',
        amount: Number(b.betAmount || 0),
        win_amount: Number(b.winAmount || 0),
        commission_amount: Number(b.commissionAmount || 0),
        status: b.status,
        created_at: b.createdAt,
        meta: {
          horse_id: b.horseId,
          horse_name: b.horseName,
          bet_type: b.betType,
          winner_horse: rr?.firstPlaceHorse ?? null,
        },
      };
    }),
    ...cr.map((b) => ({
      id: `cr_${b._id}`,
      bet_code: b.betId,
      game: 'cricket',
      game_label: 'Cricket',
      round_id: b.betId,
      detail: `${String(b.betType || '').toUpperCase()} ${b.runnerName} @ ${b.odds}`,
      multiplier: b.odds ? `${Number(b.odds).toFixed(2)}x` : '-',
      amount: Number(b.stake || 0),
      win_amount: Number(b.winAmount || 0),
      commission_amount: Number(b.commissionAmount || 0),
      status: b.status,
      created_at: b.createdAt,
      meta: {
        bet_type: b.betType,
        runner_name: b.runnerName,
        odds: b.odds,
        potential_payout: b.potentialPayout,
      },
    })),
  ];

  if (statusFilter !== 'all') {
    rows = rows.filter((r) => {
      const s = String(r.status || '').toLowerCase();
      if (statusFilter === 'won') return s === 'won' || s === 'cashed_out';
      if (statusFilter === 'lost') return s === 'lost' || s === 'crashed' || s === 'exploded' || s === 'busted';
      if (statusFilter === 'pending') return s === 'pending' || s === 'active';
      return s === statusFilter;
    });
  }

  rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const totalMatching =
    statusFilter === 'all' && fetchAll
      ? globalTotalBets
      : rows.length;
  const pagedBets = rows.slice((page - 1) * perPage, page * perPage);

  res.json({
    success: true,
    bets: pagedBets,
    counts: {
      total: globalTotalBets,
      lottery_count: lotStat.count,
      wingo_count: wgStat.count,
      andar_count: abStat.count,
      aviator_count: avStat.count,
      mines_count: mnStat.count,
      vortex_count: vxStat.count,
      teen_patti_count: tpStat.count,
      dragon_tiger_count: dtStat.count,
      roulette_count: roStat.count,
      horse_racing_count: hrStat.count,
      cricket_count: crStat.count,
    },
    stats: {
      total_bets: globalTotalBets,
      total_wagered: globalWagered,
      total_won: globalWon,
      net_profit: round2(globalWon - globalWagered),
    },
    pagination: {
      page,
      per_page: perPage,
      total: totalMatching,
      last_page: Math.max(1, Math.ceil(totalMatching / perPage)),
    },
  });
});
