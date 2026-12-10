import AdminSetting, { GAME_CATALOG } from '../../models/AdminSetting.js';
import AndarBaharBet from '../../models/AndarBaharBet.js';
import AviatorBet from '../../models/AviatorBet.js';
import Bet from '../../models/Bet.js';
import DragonTigerBet from '../../models/DragonTigerBet.js';
import HorseRaceBet from '../../models/HorseRaceBet.js';
import MinesGame from '../../models/MinesGame.js';
import RouletteBet from '../../models/RouletteBet.js';
import SportsBet from '../../models/SportsBet.js';
import TeenPattiBet from '../../models/TeenPattiBet.js';
import Transaction from '../../models/Transaction.js';
import User from '../../models/User.js';
import VortexGame from '../../models/VortexGame.js';
import WingoBet from '../../models/WingoBet.js';
import { getSlotScheduleStatus } from '../../services/lotteryEngine.js';
import { getIstParts, istMidnightUtc, round2 } from '../../utils/istTime.js';
import ApiError from '../../utils/ApiError.js';
import asyncHandler from '../../utils/asyncHandler.js';

const sumStats = async (Model, amountField, winField, winStatuses, matchExtra = {}) => {
  const [agg] = await Model.aggregate([
    { $match: matchExtra },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        wagered: { $sum: `$${amountField}` },
        won: {
          $sum: {
            $cond: [{ $in: ['$status', winStatuses] }, `$${winField}`, 0],
          },
        },
        commission: { $sum: { $ifNull: ['$commissionAmount', 0] } },
      },
    },
  ]);
  return {
    count: Number(agg?.count || 0),
    wagered: round2(agg?.wagered || 0),
    won: round2(agg?.won || 0),
    commission: round2(agg?.commission || 0),
  };
};

export const getSidebarCounts = asyncHandler(async (req, res) => {
  const [setting, pendingDeposits, pendingWithdrawals, activeMines, activeVortex] = await Promise.all([
    AdminSetting.getCurrent(),
    Transaction.countDocuments({ type: 'deposit', status: 'pending' }),
    Transaction.countDocuments({ type: 'withdrawal', status: 'pending' }),
    MinesGame.countDocuments({ status: 'active' }),
    VortexGame.countDocuments({ status: 'active' }),
  ]);

  res.json({
    success: true,
    counts: {
      pending_deposits: pendingDeposits,
      pending_withdrawals: pendingWithdrawals,
      active_mines: activeMines,
      active_vortex: activeVortex,
    },
    game_statuses: setting.getGameStatusesObject(),
  });
});

export const getDashboard = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const { dateStr } = getIstParts();
  const todayStart = istMidnightUtc(dateStr);

  const [
    totalPlayers,
    activePlayers,
    balanceAgg,
    txAgg,
    adjAgg,
    todayTxAgg,
    pendingDepositsCount,
    pendingWithdrawalsCount,
    allDepositsSample,
    allWithdrawalsSample,
    lotterySchedule,
    lotStats,
    wgStats,
    abStats,
    avStats,
    mnStats,
    vxStats,
    tpStats,
    dtStats,
    roStats,
    hrStats,
    crStats,
    recentWagers,
    recentWins,
  ] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    User.countDocuments({ role: 'user', status: 'active' }),
    User.aggregate([{ $match: { role: 'user' } }, { $group: { _id: null, total: { $sum: '$balance' } } }]),
    Transaction.aggregate([
      { $group: { _id: { type: '$type', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      { $match: { type: 'admin_adjustment' } },
      {
        $group: {
          _id: null,
          credits: { $sum: { $cond: [{ $gte: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
          debits: { $sum: { $cond: [{ $lt: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Transaction.aggregate([
      { $match: { createdAt: { $gte: todayStart } } },
      { $group: { _id: { type: '$type', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Transaction.countDocuments({ type: 'deposit', status: 'pending' }),
    Transaction.countDocuments({ type: 'withdrawal', status: 'pending' }),
    Transaction.find({ type: 'deposit' }).populate('user', 'name phone').sort({ _id: -1 }).limit(18),
    Transaction.find({ type: 'withdrawal' }).populate('user', 'name phone').sort({ _id: -1 }).limit(18),
    getSlotScheduleStatus(),
    sumStats(Bet, 'amount', 'winAmount', ['won']),
    sumStats(WingoBet, 'amount', 'winAmount', ['won']),
    sumStats(AndarBaharBet, 'amount', 'winAmount', ['won']),
    sumStats(AviatorBet, 'amount', 'winAmount', ['cashed_out']),
    sumStats(MinesGame, 'betAmount', 'winAmount', ['cashed_out']),
    sumStats(VortexGame, 'betAmount', 'winAmount', ['cashed_out', 'busted']),
    sumStats(TeenPattiBet, 'betAmount', 'winAmount', ['won']),
    sumStats(DragonTigerBet, 'betAmount', 'winAmount', ['won', 'refunded']),
    sumStats(RouletteBet, 'betAmount', 'winAmount', ['won']),
    sumStats(HorseRaceBet, 'betAmount', 'winAmount', ['won']),
    sumStats(SportsBet, 'stake', 'winAmount', ['won']),
    Transaction.find({ type: 'bet_placed' }).populate('user', 'name phone').sort({ _id: -1 }).limit(8),
    Transaction.find({ type: 'bet_won' }).populate('user', 'name phone').sort({ _id: -1 }).limit(8),
  ]);

  const sumTx = (rows, type, statuses = null) =>
    round2(
      rows
        .filter((r) => r._id.type === type && (!statuses || statuses.includes(r._id.status)))
        .reduce((s, r) => s + Number(r.total || 0), 0)
    );
  const countTx = (rows, type, statuses = null) =>
    rows
      .filter((r) => r._id.type === type && (!statuses || statuses.includes(r._id.status)))
      .reduce((s, r) => s + Number(r.count || 0), 0);

  const totalDeposits = sumTx(txAgg, 'deposit', ['approved', 'completed']);
  const approvedDepositsCount = countTx(txAgg, 'deposit', ['approved', 'completed']);
  const pendingDepositsAmount = sumTx(txAgg, 'deposit', ['pending']);

  const totalWithdrawals = sumTx(txAgg, 'withdrawal', ['approved', 'completed']);
  const settledWithdrawalsCount = countTx(txAgg, 'withdrawal', ['approved', 'completed']);
  const pendingWithdrawalsAmount = sumTx(txAgg, 'withdrawal', ['pending']);

  const adjustedCredits = round2(adjAgg[0]?.credits || 0);
  const adjustedDebits = round2(adjAgg[0]?.debits || 0);
  const totalAdjusted = round2(adjustedCredits - adjustedDebits);

  const gameModules = [
    { key: 'lottery', name: '2-Digit Lottery', path: '/results', icon: 'fa-solid fa-sliders', color: '#0284c7', ...lotStats },
    { key: 'wingo', name: 'WinGo Color Game', path: '/wingo', icon: 'fa-solid fa-gamepad', color: '#06b6d4', ...wgStats },
    { key: 'dragon_tiger', name: 'Dragon Tiger Live', path: '/dragon-tiger', icon: 'fa-solid fa-dragon', color: '#e11d48', ...dtStats },
    { key: 'andar_bahar', name: 'Andar Bahar Live', path: '/andar-bahar', icon: 'fa-solid fa-layer-group', color: '#d97706', ...abStats },
    { key: 'aviator', name: 'Aviator Live Crash', path: '/aviator', icon: 'fa-solid fa-plane-departure', color: '#dc2626', ...avStats },
    { key: 'mines', name: 'Mines 5x5', path: '/mines', icon: 'fa-solid fa-bomb', color: '#10b981', ...mnStats },
    { key: 'vortex', name: 'Vortex Wheel', path: '/vortex', icon: 'fa-solid fa-arrows-spin', color: '#0891b2', ...vxStats },
    { key: 'teen_patti', name: '20-20 Teen Patti', path: '/teen-patti', icon: 'fa-solid fa-heart', color: '#be123c', ...tpStats },
    { key: 'roulette', name: 'European Roulette', path: '/roulette', icon: 'fa-solid fa-dharmachakra', color: '#f59e0b', ...roStats },
    { key: 'horse_racing', name: 'Horse Racing Derby', path: '/horse-racing', icon: 'fa-solid fa-horse-head', color: '#b45309', ...hrStats },
    { key: 'cricket', name: 'Cricket Exchange', path: '/sports/cricket', icon: 'fa-solid fa-baseball-bat-ball', color: '#0ea5e9', ...crStats },
  ];

  const totalBets = round2(gameModules.reduce((s, g) => s + g.wagered, 0));
  const totalBetsCount = gameModules.reduce((s, g) => s + g.count, 0);
  const totalWon = round2(gameModules.reduce((s, g) => s + g.won, 0));
  const totalWonCount = countTx(txAgg, 'bet_won');

  const todayTurnover = sumTx(todayTxAgg, 'bet_placed');
  const todayBetsCount = countTx(todayTxAgg, 'bet_placed');
  const todayWon = sumTx(todayTxAgg, 'bet_won');

  const pendingFirst = (a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1);
  const recentDeposits = [...allDepositsSample].sort(pendingFirst).slice(0, 6);
  const recentWithdrawals = [...allWithdrawalsSample].sort(pendingFirst).slice(0, 6);

  const statuses = setting.getGameStatusesObject();

  res.json({
    success: true,
    kpis: {
      total_players: totalPlayers,
      active_players: activePlayers,
      wallet_exposure: round2(balanceAgg[0]?.total || 0),
      total_deposits: round2(totalDeposits),
      approved_deposits_count: approvedDepositsCount,
      pending_deposits: pendingDepositsCount,
      pending_deposits_amount: pendingDepositsAmount,
      total_withdrawals: round2(totalWithdrawals),
      settled_withdrawals_count: settledWithdrawalsCount,
      pending_withdrawals: pendingWithdrawalsCount,
      pending_withdrawals_amount: pendingWithdrawalsAmount,
      adjusted_balance: totalAdjusted,
      adjusted_credits: adjustedCredits,
      adjusted_debits: adjustedDebits,
      total_adjustments_count: Number(adjAgg[0]?.count || 0),
      net_cashflow: round2(totalDeposits - totalWithdrawals),
      total_bets_wagered: totalBets,
      total_bets_count: totalBetsCount,
      total_won: totalWon,
      total_won_count: totalWonCount,
      net_ggr: round2(totalBets - totalWon),
      today_turnover: todayTurnover,
      today_bets_count: todayBetsCount,
      today_won: todayWon,
      today_profit: round2(todayTurnover - todayWon),
    },
    lottery_timing: {
      current_slot: lotterySchedule.currentPublishedSlot?.slot_time || null,
      next_slot: lotterySchedule.nextUpcomingSlot?.slot_time || null,
      gen_datetime: lotterySchedule.nextUpcomingSlot?.gen_datetime || null,
      date: lotterySchedule.todayStr,
    },
    game_performance: gameModules.map((g) => ({
      ...g,
      permission: GAME_CATALOG[g.key]?.permission || null,
      profit: round2(g.wagered - g.won),
      is_active: statuses[g.key] ?? true,
    })),
    game_statuses: statuses,
    recent_deposits: recentDeposits,
    recent_withdrawals: recentWithdrawals,
    recent_wagers: recentWagers,
    recent_wins: recentWins,
  });
});

export const toggleGameStatus = asyncHandler(async (req, res) => {
  const gameKey = String(req.params.game || '');
  if (!GAME_CATALOG[gameKey]) {
    return res.status(404).json({ success: false, message: 'Unknown game key.' });
  }
  const perm = GAME_CATALOG[gameKey].permission;
  if (!req.user.hasPermission(perm)) {
    return res.status(403).json({ success: false, message: `Permission denied: requires ${perm}` });
  }

  const setting = await AdminSetting.getCurrent();
  let nextVal;
  if (req.body.is_active !== undefined) {
    const raw = req.body.is_active;
    nextVal = raw === true || raw === 'true' || raw === '1' || raw === 1;
  } else {
    nextVal = !setting.isGameActive(gameKey);
  }
  setting.gameStatuses.set(gameKey, nextVal);
  await setting.save();

  return res.json({
    success: true,
    game: gameKey,
    is_active: nextVal,
    game_statuses: setting.getGameStatusesObject(),
    message: `${GAME_CATALOG[gameKey].name} is now ${nextVal ? 'ACTIVE' : 'PAUSED'}.`,
  });
});

export const getSupportSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  res.json({
    success: true,
    support_email: setting.supportEmail,
  });
});

export const updateSupportSettings = asyncHandler(async (req, res) => {
  const email = String(req.body.support_email || '').trim();
  if (!email) {
    throw new ApiError(422, 'Support email is required.');
  }
  const setting = await AdminSetting.getCurrent();
  setting.supportEmail = email;
  await setting.save();

  res.json({
    success: true,
    message: 'Support email updated successfully!',
    support_email: setting.supportEmail,
  });
});

export const getAllBets = asyncHandler(async (req, res) => {
  const game = String(req.query.game || 'all');
  const status = String(req.query.status || 'all');
  const filterPreset = String(req.query.filter || 'all');
  const dateStr = String(req.query.date || '').trim();
  const search = String(req.query.search || '').trim().toLowerCase();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;

  let dateFilter = {};
  if (dateStr) {
    const start = istMidnightUtc(dateStr);
    const end = new Date(start.getTime() + 86400000);
    dateFilter = { createdAt: { $gte: start, $lt: end } };
  }

  const [lotAgg, wgAgg, abAgg, avAgg, mnAgg, vxAgg, tpAgg, dtAgg, roAgg, hrAgg, crAgg] = await Promise.all([
    sumStats(Bet, 'amount', 'winAmount', ['won'], dateFilter),
    sumStats(WingoBet, 'amount', 'winAmount', ['won'], dateFilter),
    sumStats(AndarBaharBet, 'amount', 'winAmount', ['won'], dateFilter),
    sumStats(AviatorBet, 'amount', 'winAmount', ['cashed_out'], dateFilter),
    sumStats(MinesGame, 'betAmount', 'winAmount', ['cashed_out'], dateFilter),
    sumStats(VortexGame, 'betAmount', 'winAmount', ['cashed_out', 'busted'], dateFilter),
    sumStats(TeenPattiBet, 'betAmount', 'winAmount', ['won'], dateFilter),
    sumStats(DragonTigerBet, 'betAmount', 'winAmount', ['won', 'refunded'], dateFilter),
    sumStats(RouletteBet, 'betAmount', 'winAmount', ['won'], dateFilter),
    sumStats(HorseRaceBet, 'betAmount', 'winAmount', ['won'], dateFilter),
    sumStats(SportsBet, 'stake', 'winAmount', ['won'], dateFilter),
  ]);

  const allStatsList = [lotAgg, wgAgg, abAgg, avAgg, mnAgg, vxAgg, tpAgg, dtAgg, roAgg, hrAgg, crAgg];
  const globalTotalBets = allStatsList.reduce((s, x) => s + x.count, 0);
  const globalTotalVolume = round2(allStatsList.reduce((s, x) => s + x.wagered, 0));
  const globalTotalPayout = round2(allStatsList.reduce((s, x) => s + x.won, 0));
  const globalTotalCommission = round2(allStatsList.reduce((s, x) => s + x.commission, 0));

  const mapNormStatus = (raw) => {
    if (['won', 'cashed_out'].includes(raw)) return 'won';
    if (['lost', 'crashed', 'exploded', 'busted'].includes(raw)) return 'lost';
    if (['cancelled', 'refunded'].includes(raw)) return 'cancelled';
    return 'pending';
  };

  const isWingoSub = game.startsWith('wingo_');
  const wingoSubType = isWingoSub ? game.replace('wingo_', '') : null;

  const fetchLimit = game !== 'all' || status !== 'all' || Boolean(search) || filterPreset !== 'all' ? 500 : 200;
  const fetchList = async (Model, gameKey, label, amountField, mapper, extraQuery = {}) => {
    const matchTarget = isWingoSub ? gameKey === 'wingo' : game === 'all' || game === gameKey;
    if (!matchTarget) return [];
    const query = { ...dateFilter, ...extraQuery };
    const rows = await Model.find(query).populate('user', 'name phone email').sort({ _id: -1 }).limit(fetchLimit);
    return rows.map((r) => {
      const amt = Number(r[amountField] || 0);
      const winAmt = Number(r.winAmount || 0);
      const extra = mapper(r);
      return {
        id: `${gameKey}_${r._id}`,
        game: gameKey,
        game_label: label,
        player: r.user?.name || 'User',
        phone: r.user?.phone || '-',
        email: r.user?.email || '',
        amount: amt,
        win_amount: winAmt,
        commission_amount: Number(r.commissionAmount || 0),
        multiplier: extra.multiplier ?? (amt > 0 && winAmt > 0 ? round2(winAmt / amt) : null),
        raw_status: r.status,
        status: mapNormStatus(r.status),
        created_at: r.createdAt,
        ...extra,
      };
    });
  };

  const lists = await Promise.all([
    fetchList(Bet, 'lottery', '2-Digit Slot', 'amount', (r) => ({
      round_id: `${r.resultDate} ${r.slotTime}`,
      bet_type: 'number',
      selection: String(r.chosenNumber),
      detail: `${r.slotKey}: ${r.chosenNumber}`,
    })),
    fetchList(
      WingoBet,
      'wingo',
      'WinGo',
      'amount',
      (r) => ({
        round_id: r.periodId,
        sub_type: r.gameType,
        bet_type: r.betType,
        selection: String(r.betSelection),
        detail: `${r.gameType} ${r.betType}: ${r.betSelection}`,
      }),
      wingoSubType ? { gameType: wingoSubType } : {}
    ),
    fetchList(AndarBaharBet, 'andar_bahar', 'Andar Bahar', 'amount', (r) => ({
      round_id: r.roundId,
      bet_type: r.betType,
      selection: String(r.betSelection),
      detail: `${r.betType}: ${r.betSelection}`,
    })),
    fetchList(AviatorBet, 'aviator', 'Aviator', 'amount', (r) => ({
      round_id: r.roundId,
      bet_type: 'crash',
      selection: `Slot ${r.betSlot}`,
      multiplier: r.cashoutMultiplier ? Number(r.cashoutMultiplier) : null,
      detail: `Slot ${r.betSlot} (${r.cashoutMultiplier || '-'}x)`,
    })),
    fetchList(MinesGame, 'mines', 'Mines 5x5', 'betAmount', (r) => ({
      round_id: r.gameId,
      bet_type: 'mines',
      selection: `${r.minesCount} Mines`,
      multiplier: r.currentMultiplier ? Number(r.currentMultiplier) : null,
      detail: `${r.minesCount} mines, step ${r.currentStep}`,
    })),
    fetchList(VortexGame, 'vortex', 'Vortex Wheel', 'betAmount', (r) => ({
      round_id: r.gameId,
      bet_type: 'vortex',
      selection: `Ring ${r.currentRing}`,
      multiplier: r.currentMultiplier ? Number(r.currentMultiplier) : null,
      detail: `Ring ${r.currentRing} (${r.currentMultiplier}x)`,
    })),
    fetchList(TeenPattiBet, 'teen_patti', 'Teen Patti', 'betAmount', (r) => ({
      round_id: r.roundId,
      bet_type: r.betType,
      selection: r.betType,
      detail: r.betType,
    })),
    fetchList(DragonTigerBet, 'dragon_tiger', 'Dragon Tiger', 'betAmount', (r) => ({
      round_id: r.roundId,
      bet_type: r.betType,
      selection: r.betType,
      detail: r.betType,
    })),
    fetchList(RouletteBet, 'roulette', 'Roulette 36x', 'betAmount', (r) => ({
      round_id: r.roundId,
      bet_type: r.betType,
      selection: String(r.betValue),
      detail: `${r.betType}: ${r.betValue}`,
    })),
    fetchList(HorseRaceBet, 'horse_racing', 'Horse Racing', 'betAmount', (r) => ({
      round_id: r.roundId,
      bet_type: r.betType,
      selection: `${r.horseName} (${r.betType})`,
      detail: `${r.horseName} (${r.betType})`,
    })),
    fetchList(SportsBet, 'cricket', 'Cricket', 'stake', (r) => ({
      round_id: r.betId,
      bet_type: r.betType,
      selection: `${r.runnerName} @ ${r.odds}`,
      multiplier: Number(r.odds || 0),
      detail: `${r.betType.toUpperCase()} ${r.runnerName} @ ${r.odds}`,
    })),
  ]);

  let combined = lists.flat().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  // Compute global spotlight across current game/date selection before narrow status/search filters
  const sortedByAmt = [...combined].sort((a, b) => b.amount - a.amount);
  const topBet = sortedByAmt[0] || null;
  const topColorUser =
    sortedByAmt.find((b) => ['color', 'red', 'black', 'green', 'violet'].includes(String(b.bet_type || '').toLowerCase())) || null;
  const topNumberUser =
    sortedByAmt.find(
      (b) => ['number', 'straight'].includes(String(b.bet_type || '').toLowerCase()) || b.game === 'lottery'
    ) || null;

  if (status !== 'all') {
    combined = combined.filter((b) => b.status === status || b.raw_status === status);
  }
  if (search) {
    combined = combined.filter(
      (b) =>
        b.player.toLowerCase().includes(search) ||
        b.phone.toLowerCase().includes(search) ||
        b.email.toLowerCase().includes(search) ||
        String(b.round_id || '').toLowerCase().includes(search) ||
        String(b.detail || '').toLowerCase().includes(search)
    );
  }

  if (filterPreset === 'higher_amount') {
    combined.sort((a, b) => b.amount - a.amount);
  } else if (filterPreset === 'higher_color_user') {
    combined = combined
      .filter((b) => ['color', 'red', 'black', 'green', 'violet'].includes(String(b.bet_type || '').toLowerCase()))
      .sort((a, b) => b.amount - a.amount);
  } else if (filterPreset === 'higher_no_user') {
    combined = combined
      .filter((b) => ['number', 'straight'].includes(String(b.bet_type || '').toLowerCase()) || b.game === 'lottery')
      .sort((a, b) => b.amount - a.amount);
  }

  const totalFiltered = combined.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / perPage));
  const safePage = Math.min(page, totalPages);
  const pagedBets = combined.slice((safePage - 1) * perPage, safePage * perPage);

  res.json({
    success: true,
    stats: {
      total_bets: globalTotalBets,
      total_volume: globalTotalVolume,
      total_payout: globalTotalPayout,
      total_commission: globalTotalCommission,
      net_profit: round2(globalTotalVolume - globalTotalPayout),
      filtered_count: totalFiltered,
      horse_racing_count: hrAgg.count,
      horse_racing_volume: hrAgg.wagered,
      roulette_count: roAgg.count,
      roulette_volume: roAgg.wagered,
      aviator_count: avAgg.count,
      aviator_volume: avAgg.wagered,
      mines_count: mnAgg.count,
      mines_volume: mnAgg.wagered,
      andar_count: abAgg.count,
      andar_volume: abAgg.wagered,
      lottery_count: lotAgg.count,
      lottery_volume: lotAgg.wagered,
      wingo_count: wgAgg.count,
      wingo_volume: wgAgg.wagered,
      vortex_count: vxAgg.count,
      vortex_volume: vxAgg.wagered,
      teen_patti_count: tpAgg.count,
      teen_patti_volume: tpAgg.wagered,
      dragon_tiger_count: dtAgg.count,
      dragon_tiger_volume: dtAgg.wagered,
      cricket_count: crAgg.count,
      cricket_volume: crAgg.wagered,
    },
    spotlight: {
      topBet,
      topColorUser,
      topNumberUser,
      top_bet: topBet,
      top_color_user: topColorUser,
      top_number_user: topNumberUser,
    },
    pagination: {
      page: safePage,
      per_page: perPage,
      total: totalFiltered,
      last_page: totalPages,
    },
    bets: pagedBets,
  });
});
