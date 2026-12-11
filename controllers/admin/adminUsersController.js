import mongoose from 'mongoose';
import AdminRole from '../../models/AdminRole.js';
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
import ApiError from '../../utils/ApiError.js';
import asyncHandler from '../../utils/asyncHandler.js';
import { istMidnightUtc, round2 } from '../../utils/istTime.js';

const sumUserBets = async (Model, userId, amountField, winField, winStatuses) => {
  const [agg] = await Model.aggregate([
    { $match: { user: userId } },
    {
      $group: {
        _id: null,
        bets: { $sum: 1 },
        wagered: { $sum: `$${amountField}` },
        won: { $sum: { $cond: [{ $in: ['$status', winStatuses] }, `$${winField}`, 0] } },
      },
    },
  ]);
  const wagered = round2(agg?.wagered || 0);
  const won = round2(agg?.won || 0);
  return {
    bets: Number(agg?.bets || 0),
    wagered,
    won,
    net_pnl: round2(won - wagered),
  };
};

export const getUsers = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;

  const filter = { role: 'user' };
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const ors = [{ name: regex }, { phone: regex }, { email: regex }];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const [total, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  const userIds = users.map((u) => u._id);
  const betCountsAgg = await Transaction.aggregate([
    { $match: { user: { $in: userIds }, type: 'bet_placed' } },
    { $group: { _id: '$user', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(betCountsAgg.map((b) => [String(b._id), Number(b.count || 0)]));

  res.json({
    success: true,
    pagination: {
      page,
      per_page: perPage,
      total,
      last_page: Math.max(1, Math.ceil(total / perPage)),
    },
    users: users.map((u) => ({
      id: String(u._id),
      name: u.name,
      phone: u.phone,
      email: u.email,
      balance: Number(u.balance),
      bets_count: countMap[String(u._id)] || 0,
      status: u.status,
      referral_code: u.referralCode,
      created_at: u.createdAt,
    })),
  });
});

export const createUser = asyncHandler(async (req, res) => {
  const { name, phone, email, password, balance, referral_code: referralCode } = req.body;
  if (!name || !phone || !password) {
    throw new ApiError(422, 'Name, phone and password are required.');
  }

  const existing = await User.findOne({
    $or: [{ phone: String(phone).trim() }, ...(email ? [{ email: String(email).trim().toLowerCase() }] : [])],
  });
  if (existing) throw new ApiError(409, 'Phone or email already registered.');

  let referredBy = null;
  if (referralCode) {
    const parent = await User.findOne({ referralCode: String(referralCode).trim().toUpperCase() });
    if (!parent) throw new ApiError(422, 'Invalid referral code.');
    referredBy = parent._id;
  }

  const initBalance = Math.max(0, round2(balance || 0));
  const user = await User.create({
    name: String(name).trim(),
    phone: String(phone).trim(),
    ...(email && { email: String(email).trim().toLowerCase() }),
    password,
    balance: initBalance,
    role: 'user',
    status: 'active',
    referredBy,
  });

  if (initBalance > 0) {
    await Transaction.create({
      user: user._id,
      type: 'admin_adjustment',
      amount: initBalance,
      balanceBefore: 0,
      balanceAfter: initBalance,
      status: 'completed',
      reviewedBy: req.user._id,
      notes: 'Initial balance credited during admin account creation',
      adminNotes: 'Admin credit: Initial opening balance',
    });
  }

  res.status(201).json({
    success: true,
    message: 'Player account created successfully!',
    credentials: {
      id: String(user._id),
      name: user.name,
      phone: user.phone,
      password,
      balance: initBalance,
      referral_code: user.referralCode,
    },
  });
});

export const adjustUserBalance = asyncHandler(async (req, res) => {
  const rawInput = String(req.body.action || req.body.type || '').trim().toLowerCase();
  const rawAction = ['credit', 'bonus', 'add'].includes(rawInput) ? 'credit' : rawInput;
  if (!['credit', 'debit'].includes(rawAction)) {
    throw new ApiError(422, 'Action must be either credit or debit.');
  }
  const type = rawAction;
  const amount = round2(req.body.amount);
  const customNote = String(req.body.notes || '').trim();
  const noteText = customNote ? `Admin ${type}: ${customNote}` : `Admin ${type}`;

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(422, 'Amount must be greater than 0.');
  }

  const query = { _id: req.params.id };
  if (type === 'debit') query.balance = { $gte: amount };

  const updated = await User.findOneAndUpdate(
    query,
    { $inc: { balance: type === 'credit' ? amount : -amount } },
    { new: true }
  );

  if (!updated) {
    throw new ApiError(422, type === 'debit' ? 'Insufficient user balance for debit.' : 'User not found.');
  }

  const balanceAfter = round2(updated.balance);
  const balanceBefore = type === 'credit' ? round2(balanceAfter - amount) : round2(balanceAfter + amount);

  try {
    await Transaction.create({
      user: updated._id,
      type: 'admin_adjustment',
      amount,
      balanceBefore,
      balanceAfter,
      status: 'completed',
      reviewedBy: req.user._id,
      notes: noteText,
      adminNotes: noteText,
    });
  } catch (err) {
    await User.updateOne(
      { _id: updated._id },
      { $inc: { balance: type === 'credit' ? -amount : amount } }
    ).catch(() => {});
    throw err;
  }

  res.json({
    success: true,
    message: `₹${amount.toFixed(2)} ${type}ed successfully!`,
    new_balance: balanceAfter,
  });
});

export const toggleUserStatus = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found.');
  user.status = user.status === 'active' ? 'banned' : 'active';
  await user.save();

  res.json({
    success: true,
    status: user.status,
    message: `Player ${user.status === 'active' ? 'activated' : 'banned'}.`,
  });
});

export const getLedgerIndex = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const sort = String(req.query.sort || 'id_desc');
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;

  const filter = { role: 'user' };
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const ors = [{ name: regex }, { phone: regex }, { email: regex }];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const [allPlayersCount, activePlayersCount, balAgg, globalTxAgg, globalAdjAgg, matchingUsers] = await Promise.all([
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
        },
      },
    ]),
    User.find(filter).sort({ _id: -1 }),
  ]);

  const userIds = matchingUsers.map((u) => u._id);
  const [userTxAgg, userAdjAgg] = await Promise.all([
    Transaction.aggregate([
      { $match: { user: { $in: userIds } } },
      { $group: { _id: { user: '$user', type: '$type', status: '$status' }, total: { $sum: '$amount' } } },
    ]),
    Transaction.aggregate([
      { $match: { user: { $in: userIds }, type: 'admin_adjustment' } },
      {
        $group: {
          _id: '$user',
          credits: { $sum: { $cond: [{ $gte: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
          debits: { $sum: { $cond: [{ $lt: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
        },
      },
    ]),
  ]);

  const byUser = {};
  for (const row of userTxAgg) {
    const uid = String(row._id.user);
    if (!byUser[uid]) byUser[uid] = { deposit: 0, withdrawal: 0, bet_placed: 0, bet_won: 0 };
    if (row._id.type === 'deposit' && ['approved', 'completed'].includes(row._id.status)) {
      byUser[uid].deposit += Number(row.total || 0);
    } else if (row._id.type === 'withdrawal' && ['approved', 'completed'].includes(row._id.status)) {
      byUser[uid].withdrawal += Number(row.total || 0);
    } else if (row._id.type === 'bet_placed') {
      byUser[uid].bet_placed += Number(row.total || 0);
    } else if (row._id.type === 'bet_won') {
      byUser[uid].bet_won += Number(row.total || 0);
    }
  }
  const adjByUser = Object.fromEntries(
    userAdjAgg.map((a) => [String(a._id), { credits: round2(a.credits || 0), debits: round2(a.debits || 0) }])
  );

  let rows = matchingUsers.map((u) => {
    const m = byUser[String(u._id)] || { deposit: 0, withdrawal: 0, bet_placed: 0, bet_won: 0 };
    const adj = adjByUser[String(u._id)] || { credits: 0, debits: 0 };
    return {
      id: String(u._id),
      name: u.name,
      phone: u.phone,
      email: u.email,
      created_at: u.createdAt,
      balance: Number(u.balance),
      status: u.status,
      total_deposited: round2(m.deposit),
      total_withdrawn: round2(m.withdrawal),
      total_adjusted_credits: adj.credits,
      total_adjusted_debits: adj.debits,
      net_adjusted: round2(adj.credits - adj.debits),
      total_bet: round2(m.bet_placed),
      total_won: round2(m.bet_won),
      net_pnl: round2(m.bet_won - m.bet_placed),
    };
  });

  if (sort === 'balance_desc') rows.sort((a, b) => b.balance - a.balance);
  else if (sort === 'balance_asc') rows.sort((a, b) => a.balance - b.balance);
  else if (sort === 'deposited_desc') rows.sort((a, b) => b.total_deposited - a.total_deposited);
  else if (sort === 'withdrawn_desc') rows.sort((a, b) => b.total_withdrawn - a.total_withdrawn);
  else if (sort === 'bet_desc') rows.sort((a, b) => b.total_bet - a.total_bet);
  else if (sort === 'won_desc') rows.sort((a, b) => b.total_won - a.total_won);
  else if (sort === 'name_asc') rows.sort((a, b) => a.name.localeCompare(b.name));

  const sumGlobal = (type, okStatuses = null) =>
    round2(
      globalTxAgg
        .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
        .reduce((s, r) => s + Number(r.total || 0), 0)
    );
  const countGlobal = (type, okStatuses = null) =>
    globalTxAgg
      .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
      .reduce((s, r) => s + Number(r.count || 0), 0);

  const gDeposits = sumGlobal('deposit', ['approved', 'completed']);
  const gWithdrawals = sumGlobal('withdrawal', ['approved', 'completed']);
  const gBets = sumGlobal('bet_placed');
  const gWon = sumGlobal('bet_won');
  const gAdjCr = round2(globalAdjAgg[0]?.credits || 0);
  const gAdjDr = round2(globalAdjAgg[0]?.debits || 0);

  const totalMatching = rows.length;
  const lastPage = Math.max(1, Math.ceil(totalMatching / perPage));
  const safePage = Math.min(page, lastPage);
  const pagedPlayers = rows.slice((safePage - 1) * perPage, safePage * perPage);

  res.json({
    success: true,
    global_stats: {
      total_players: allPlayersCount,
      active_players: activePlayersCount,
      total_player_balance: round2(balAgg[0]?.total || 0),
      total_balance: round2(balAgg[0]?.total || 0),
      total_deposits: gDeposits,
      approved_deposits_count: countGlobal('deposit', ['approved', 'completed']),
      pending_deposits_count: countGlobal('deposit', ['pending']),
      total_withdrawn: gWithdrawals,
      total_withdrawals: gWithdrawals,
      settled_withdrawals_count: countGlobal('withdrawal', ['approved', 'completed']),
      pending_withdrawals_count: countGlobal('withdrawal', ['pending']),
      total_adjusted_credits: gAdjCr,
      total_adjusted_debits: gAdjDr,
      net_adjusted: round2(gAdjCr - gAdjDr),
      total_bet: gBets,
      total_bets: gBets,
      total_bets_count: countGlobal('bet_placed'),
      total_won: gWon,
      net_ggr: round2(gBets - gWon),
    },
    pagination: {
      page: safePage,
      per_page: perPage,
      total: totalMatching,
      last_page: lastPage,
    },
    players: pagedPlayers,
  });
});

export const getLedgerDetail = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'Player not found.');

  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 30;
  const typeParam = String(req.query.type || 'all');
  const dateFrom = String(req.query.date_from || '').trim();
  const dateTo = String(req.query.date_to || '').trim();
  const search = String(req.query.search || '').trim();

  const filter = { user: user._id };
  if (typeParam !== 'all') {
    if (typeParam === 'admin_adjustments') filter.type = 'admin_adjustment';
    else filter.type = typeParam;
  }
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = istMidnightUtc(dateFrom);
    if (dateTo) filter.createdAt.$lt = new Date(istMidnightUtc(dateTo).getTime() + 86400000);
  }
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const ors = [{ utrNumber: regex }, { notes: regex }, { adminNotes: regex }, { accountDetails: regex }];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const [
    totalTx,
    transactions,
    allUserTxAgg,
    allUserAdjAgg,
    gLot,
    gWg,
    gAb,
    gAv,
    gMn,
    gVx,
    gTp,
    gDt,
    gRo,
    gHr,
    gCr,
  ] = await Promise.all([
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .populate('reviewedBy', 'name')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
    Transaction.aggregate([
      { $match: { user: user._id } },
      { $group: { _id: { type: '$type', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      { $match: { user: user._id, type: 'admin_adjustment' } },
      {
        $group: {
          _id: null,
          credits: { $sum: { $cond: [{ $gte: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
          debits: { $sum: { $cond: [{ $lt: ['$balanceAfter', '$balanceBefore'] }, '$amount', 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
    sumUserBets(Bet, user._id, 'amount', 'winAmount', ['won']),
    sumUserBets(WingoBet, user._id, 'amount', 'winAmount', ['won']),
    sumUserBets(AndarBaharBet, user._id, 'amount', 'winAmount', ['won']),
    sumUserBets(AviatorBet, user._id, 'amount', 'winAmount', ['cashed_out']),
    sumUserBets(MinesGame, user._id, 'betAmount', 'winAmount', ['cashed_out']),
    sumUserBets(VortexGame, user._id, 'betAmount', 'winAmount', ['cashed_out', 'busted']),
    sumUserBets(TeenPattiBet, user._id, 'betAmount', 'winAmount', ['won']),
    sumUserBets(DragonTigerBet, user._id, 'betAmount', 'winAmount', ['won', 'refunded']),
    sumUserBets(RouletteBet, user._id, 'betAmount', 'winAmount', ['won']),
    sumUserBets(HorseRaceBet, user._id, 'betAmount', 'winAmount', ['won']),
    sumUserBets(SportsBet, user._id, 'stake', 'winAmount', ['won']),
  ]);

  const sumU = (type, okStatuses = null) =>
    round2(
      allUserTxAgg
        .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
        .reduce((s, r) => s + Number(r.total || 0), 0)
    );
  const countU = (type, okStatuses = null) =>
    allUserTxAgg
      .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
      .reduce((s, r) => s + Number(r.count || 0), 0);

  const depApproved = sumU('deposit', ['approved', 'completed']);
  const withApproved = sumU('withdrawal', ['approved', 'completed']);
  const adminCredits = round2(allUserAdjAgg[0]?.credits || 0);
  const adminDebits = round2(allUserAdjAgg[0]?.debits || 0);
  const totalBet = sumU('bet_placed');
  const totalWon = sumU('bet_won');
  const allCount = allUserTxAgg.reduce((s, r) => s + Number(r.count || 0), 0);

  const lastPage = Math.max(1, Math.ceil(totalTx / perPage));

  res.json({
    success: true,
    player: {
      id: String(user._id),
      name: user.name,
      phone: user.phone,
      email: user.email,
      balance: Number(user.balance),
      status: user.status,
      referral_code: user.referralCode,
      created_at: user.createdAt,
    },
    stats: {
      deposit_approved: depApproved,
      deposit_count: countU('deposit', ['approved', 'completed']),
      withdrawal_approved: withApproved,
      withdrawal_count: countU('withdrawal', ['approved', 'completed']),
      withdrawal_pending: sumU('withdrawal', ['pending']),
      withdrawal_pending_count: countU('withdrawal', ['pending']),
      admin_credits: adminCredits,
      admin_debits: adminDebits,
      admin_net_adjusted: round2(adminCredits - adminDebits),
      total_bet: totalBet,
      bet_count: countU('bet_placed'),
      total_won: totalWon,
      won_count: countU('bet_won'),
      net_pl: round2(totalWon - totalBet),
    },
    type_counts: {
      all: allCount,
      deposit: countU('deposit'),
      withdrawal: countU('withdrawal'),
      admin_adjustment: Number(allUserAdjAgg[0]?.count || 0),
      bet_placed: countU('bet_placed'),
      bet_won: countU('bet_won'),
    },
    game_stats: [
      { key: 'lottery', name: '2-Digit Lottery', icon: 'fa-solid fa-sliders', ...gLot },
      { key: 'wingo', name: 'WinGo Color', icon: 'fa-solid fa-gamepad', ...gWg },
      { key: 'andar_bahar', name: 'Andar Bahar', icon: 'fa-solid fa-layer-group', ...gAb },
      { key: 'aviator', name: 'Aviator Crash', icon: 'fa-solid fa-plane-departure', ...gAv },
      { key: 'mines', name: 'Mines 5x5', icon: 'fa-solid fa-bomb', ...gMn },
      { key: 'vortex', name: 'Vortex Wheel', icon: 'fa-solid fa-arrows-spin', ...gVx },
      { key: 'teen_patti', name: '20-20 Teen Patti', icon: 'fa-solid fa-heart', ...gTp },
      { key: 'dragon_tiger', name: 'Dragon Tiger', icon: 'fa-solid fa-dragon', ...gDt },
      { key: 'roulette', name: 'European Roulette', icon: 'fa-solid fa-dharmachakra', ...gRo },
      { key: 'horse_racing', name: 'Horse Racing', icon: 'fa-solid fa-horse-head', ...gHr },
      { key: 'cricket', name: 'Cricket Sports', icon: 'fa-solid fa-baseball-bat-ball', ...gCr },
    ],
    pagination: {
      page,
      per_page: perPage,
      total: totalTx,
      last_page: lastPage,
    },
    transactions,
  });
});

export const exportLedgerCsv = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'Player not found.');

  const filter = { user: user._id };
  const typeParam = String(req.query.type || 'all');
  if (typeParam !== 'all') {
    if (typeParam === 'admin_adjustments') filter.type = 'admin_adjustment';
    else filter.type = typeParam;
  }
  if (req.query.date_from || req.query.date_to) {
    filter.createdAt = {};
    if (req.query.date_from) filter.createdAt.$gte = istMidnightUtc(String(req.query.date_from));
    if (req.query.date_to) {
      filter.createdAt.$lt = new Date(istMidnightUtc(String(req.query.date_to)).getTime() + 86400000);
    }
  }

  const txs = await Transaction.find(filter).populate('reviewedBy', 'name').sort({ _id: -1 });
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

  const lines = [
    `Player Account Statement,${esc(user.name)},Phone,${esc(user.phone)},Current Balance,${Number(user.balance).toFixed(2)}`,
    'Date (IST),Txn ID,Type,UTR / Ref,Payment Mode,Debit (-),Credit (+),Balance Before,Balance After,Status,Reviewer,Notes',
  ];

  for (const t of txs) {
    const isDebit =
      t.type === 'withdrawal' ||
      t.type === 'bet_placed' ||
      (t.type === 'admin_adjustment' && Number(t.balanceAfter) < Number(t.balanceBefore));
    const debit = isDebit ? Number(t.amount).toFixed(2) : '0.00';
    const credit = !isDebit ? Number(t.amount).toFixed(2) : '0.00';
    const istDate = new Date(t.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    lines.push(
      [
        esc(istDate),
        esc(t._id),
        esc(t.type),
        esc(t.utrNumber || ''),
        esc(t.paymentMethod || ''),
        debit,
        credit,
        Number(t.balanceBefore || 0).toFixed(2),
        Number(t.balanceAfter || 0).toFixed(2),
        esc(t.status),
        esc(t.reviewedBy?.name || 'System'),
        esc(t.adminNotes || t.notes || ''),
      ].join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="ledger-${user.phone || user._id}.csv"`);
  res.send(lines.join('\n'));
});

export const getRolesAndStaff = asyncHandler(async (req, res) => {
  await AdminRole.ensureDefaults();
  const [roles, staff] = await Promise.all([
    AdminRole.find().sort({ _id: 1 }),
    User.find({ role: 'admin' }).populate('adminRole').sort({ _id: 1 }),
  ]);

  res.json({
    success: true,
    permission_catalog: AdminRole.permissionCatalog(),
    roles: roles.map((r) => ({
      id: String(r._id),
      name: r.name,
      slug: r.slug,
      description: r.description,
      permissions: r.permissions,
      is_system: r.isSystem,
      users_count: staff.filter((s) => String(s.adminRole?._id || '') === String(r._id)).length,
    })),
    staff: staff.map((s) => ({
      id: String(s._id),
      name: s.name,
      username: s.username,
      phone: s.phone,
      email: s.email,
      status: s.status,
      created_at: s.createdAt,
      role_id: s.adminRole ? String(s.adminRole._id) : null,
      role_name: s.adminRole ? s.adminRole.name : 'Super Admin (Unassigned)',
      is_super_admin: Boolean(s.adminRole?.slug === 'super-admin' || s.adminRole?.isSystem),
    })),
  });
});

export const storeRole = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new ApiError(422, 'Role name is required.');
  const perms = Array.isArray(req.body.permissions) ? req.body.permissions : [];
  if (perms.length === 0) throw new ApiError(422, 'Select at least one permission.');
  let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `role-${Date.now()}`;
  if (await AdminRole.exists({ slug })) {
    slug = `${slug}-${Date.now().toString().slice(-4)}`;
  }

  const role = await AdminRole.create({
    name,
    slug,
    description: String(req.body.description || ''),
    permissions: perms,
  });
  res.status(201).json({ success: true, message: 'Role created!', role });
});

export const updateRole = asyncHandler(async (req, res) => {
  const role = await AdminRole.findById(req.params.id);
  if (!role) throw new ApiError(404, 'Role not found.');
  if (!role.isSystem && req.body.name) role.name = String(req.body.name).trim();
  if (req.body.description !== undefined) role.description = String(req.body.description);
  if (Array.isArray(req.body.permissions)) {
    if (!role.isSystem && req.body.permissions.length === 0) {
      throw new ApiError(422, 'Select at least one permission.');
    }
    role.permissions = req.body.permissions;
  }
  await role.save();
  res.json({ success: true, message: 'Role updated!', role });
});

export const destroyRole = asyncHandler(async (req, res) => {
  const role = await AdminRole.findById(req.params.id);
  if (!role) throw new ApiError(404, 'Role not found.');
  if (role.isSystem || role.slug === 'super-admin') {
    throw new ApiError(422, 'System roles cannot be deleted.');
  }
  const assigned = await User.countDocuments({ adminRole: role._id });
  if (assigned > 0) throw new ApiError(422, 'Cannot delete role assigned to staff accounts.');
  await role.deleteOne();
  res.json({ success: true, message: 'Role deleted.' });
});

export const storeStaff = asyncHandler(async (req, res) => {
  const { name, username, phone, email, password, admin_role_id: adminRoleId } = req.body;
  if (!name || !password || (!phone && !email && !username)) {
    throw new ApiError(422, 'Name, password and identifier required.');
  }
  if (!adminRoleId || !mongoose.Types.ObjectId.isValid(adminRoleId)) {
    throw new ApiError(422, 'Please select a valid staff role.');
  }
  const roleDoc = await AdminRole.findById(adminRoleId);
  if (!roleDoc) throw new ApiError(422, 'Selected role does not exist.');

  const normUser = username ? String(username).trim().toLowerCase() : undefined;
  const normPhone = phone ? String(phone).trim() : undefined;
  const normEmail = email ? String(email).trim().toLowerCase() : undefined;

  const conflictOrs = [];
  if (normUser) conflictOrs.push({ username: normUser });
  if (normPhone) conflictOrs.push({ phone: normPhone });
  if (normEmail) conflictOrs.push({ email: normEmail });
  if (conflictOrs.length > 0) {
    const exists = await User.exists({ $or: conflictOrs });
    if (exists) throw new ApiError(409, 'Username, phone, or email is already in use.');
  }

  const staff = await User.create({
    name: String(name).trim(),
    ...(normUser && { username: normUser }),
    ...(normPhone && { phone: normPhone }),
    ...(normEmail && { email: normEmail }),
    password,
    role: 'admin',
    adminRole: roleDoc._id,
    status: 'active',
  });
  res.status(201).json({ success: true, message: 'Staff account created!', staff });
});

export const updateStaff = asyncHandler(async (req, res) => {
  const staff = await User.findOne({ _id: req.params.id, role: 'admin' });
  if (!staff) throw new ApiError(404, 'Staff member not found.');

  if (req.body.name) staff.name = String(req.body.name).trim();
  if (req.body.username !== undefined) {
    staff.username = req.body.username ? String(req.body.username).trim().toLowerCase() : undefined;
  }
  if (req.body.phone !== undefined) staff.phone = req.body.phone ? String(req.body.phone).trim() : undefined;
  if (req.body.email !== undefined) staff.email = req.body.email ? String(req.body.email).trim().toLowerCase() : undefined;
  if (req.body.admin_role_id !== undefined) {
    if (!req.body.admin_role_id || !mongoose.Types.ObjectId.isValid(req.body.admin_role_id)) {
      throw new ApiError(422, 'Please select a valid staff role.');
    }
    const roleDoc = await AdminRole.findById(req.body.admin_role_id);
    if (!roleDoc) throw new ApiError(422, 'Selected role does not exist.');
    staff.adminRole = roleDoc._id;
  }
  if (req.body.status && ['active', 'suspended'].includes(req.body.status)) {
    if (String(staff._id) === String(req.user._id) && req.body.status !== 'active') {
      throw new ApiError(422, 'You cannot suspend your own account.');
    }
    staff.status = req.body.status;
  }
  if (req.body.password && String(req.body.password).length >= 6) {
    staff.password = String(req.body.password);
  }
  await staff.save();
  res.json({ success: true, message: 'Staff account updated!' });
});

export const toggleStaffStatus = asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    throw new ApiError(422, 'You cannot suspend your own account.');
  }
  const staff = await User.findOne({ _id: req.params.id, role: 'admin' });
  if (!staff) throw new ApiError(404, 'Staff member not found.');
  staff.status = staff.status === 'active' ? 'suspended' : 'active';
  await staff.save();
  res.json({ success: true, status: staff.status, message: 'Staff status updated.' });
});

export const destroyStaff = asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    throw new ApiError(422, 'You cannot delete your own account.');
  }
  const deleted = await User.findOneAndDelete({ _id: req.params.id, role: 'admin' });
  if (!deleted) throw new ApiError(404, 'Staff member not found.');
  res.json({ success: true, message: 'Staff account deleted.' });
});
