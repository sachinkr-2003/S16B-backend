import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import AdminSetting from '../../models/AdminSetting.js';
import PaymentQr from '../../models/PaymentQr.js';
import Transaction from '../../models/Transaction.js';
import User from '../../models/User.js';
import { processFirstDepositCommission } from '../../services/referralService.js';
import { getIstParts, istMidnightUtc, round2 } from '../../utils/istTime.js';
import ApiError from '../../utils/ApiError.js';
import asyncHandler from '../../utils/asyncHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.join(__dirname, '..', '..', 'uploads');

const QR_META = {
  gpay: { name: 'Google Pay', icon_class: 'fa-brands fa-google-pay', badge_color: '#2563eb' },
  google_pay: { name: 'Google Pay', icon_class: 'fa-brands fa-google-pay', badge_color: '#2563eb' },
  phonepe: { name: 'PhonePe', icon_class: 'fa-solid fa-mobile-screen-button', badge_color: '#6739b7' },
  paytm: { name: 'Paytm', icon_class: 'fa-solid fa-wallet', badge_color: '#00baf2' },
  bhim: { name: 'BHIM UPI', icon_class: 'fa-solid fa-building-columns', badge_color: '#16a34a' },
  navi: { name: 'Navi UPI', icon_class: 'fa-solid fa-qrcode', badge_color: '#0d9488' },
  other: { name: 'UPI QR', icon_class: 'fa-solid fa-qrcode', badge_color: '#475569' },
};

const toUploadUrl = (p) => (p ? `/uploads/${String(p).replace(/\\/g, '/').replace(/^\/+/, '')}` : '');

const formatQr = (q) => {
  const meta = QR_META[q.platform] || QR_META.other;
  return {
    id: String(q._id),
    platform: q.platform,
    platform_name: q.platformName,
    upi_id: q.upiId,
    upi_name: q.upiName,
    qr_code_url: toUploadUrl(q.qrCodePath),
    icon_class: meta.icon_class,
    badge_color: meta.badge_color,
    is_active: q.isActive,
    display_order: q.displayOrder,
  };
};

export const getPaymentSettings = asyncHandler(async (req, res) => {
  const [setting, qrs] = await Promise.all([
    AdminSetting.getCurrent(),
    PaymentQr.find().sort({ displayOrder: 1, _id: 1 }),
  ]);

  res.json({
    success: true,
    settings: {
      site_name: setting.siteName,
      upi_id: setting.upiId,
      upi_name: setting.upiName,
      business_name: setting.businessName,
      bank_account_number: setting.bankAccountNumber,
      bank_ifsc: setting.bankIfsc,
      bank_name: setting.bankName,
      qr_code_url: toUploadUrl(setting.qrCodePath),
      instructions: setting.instructions,
      min_deposit: setting.minDeposit,
      max_deposit: setting.maxDeposit,
      min_withdrawal: setting.minWithdrawal,
      win_multiplier: setting.winMultiplier,
      win_commission_percent: setting.winCommissionPercent,
      referral_commission_percent: setting.referralCommissionPercent,
      betting_lock_minutes: setting.bettingLockMinutes,
      auto_result_mode: setting.autoResultMode,
      house_profit_rate: setting.houseProfitRate,
      lottery_min_bet: setting.lotteryMinBet,
      lottery_max_bet: setting.lotteryMaxBet,
      wingo_min_bet: setting.wingoMinBet,
      wingo_max_bet: setting.wingoMaxBet,
      mines_min_bet: setting.minesMinBet,
      mines_max_bet: setting.minesMaxBet,
      mines_house_edge: setting.minesHouseEdge,
      mines_jackpot_min_bet: setting.minesJackpotMinBet,
      mines_jackpot_pool: setting.minesJackpotPool,
      support_email: setting.supportEmail,
    },
    qrs: qrs.map(formatQr),
  });
});

export const updatePaymentSettings = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const fieldMap = {
    site_name: 'siteName',
    upi_id: 'upiId',
    upi_name: 'upiName',
    business_name: 'businessName',
    bank_account_number: 'bankAccountNumber',
    bank_ifsc: 'bankIfsc',
    bank_name: 'bankName',
    instructions: 'instructions',
    min_deposit: 'minDeposit',
    max_deposit: 'maxDeposit',
    min_withdrawal: 'minWithdrawal',
    win_multiplier: 'winMultiplier',
    win_commission_percent: 'winCommissionPercent',
    referral_commission_percent: 'referralCommissionPercent',
    betting_lock_minutes: 'bettingLockMinutes',
    auto_result_mode: 'autoResultMode',
    house_profit_rate: 'houseProfitRate',
    lottery_min_bet: 'lotteryMinBet',
    lottery_max_bet: 'lotteryMaxBet',
    wingo_min_bet: 'wingoMinBet',
    wingo_max_bet: 'wingoMaxBet',
    mines_min_bet: 'minesMinBet',
    mines_max_bet: 'minesMaxBet',
    mines_house_edge: 'minesHouseEdge',
    mines_jackpot_min_bet: 'minesJackpotMinBet',
    mines_jackpot_pool: 'minesJackpotPool',
    support_email: 'supportEmail',
  };

  for (const [snake, camel] of Object.entries(fieldMap)) {
    if (req.body[snake] !== undefined) {
      if (snake === 'auto_result_mode') {
        setting[camel] = req.body[snake] === true || req.body[snake] === 'true' || req.body[snake] === '1';
      } else if (
        [
          'min_deposit', 'max_deposit', 'min_withdrawal', 'win_multiplier',
          'win_commission_percent', 'referral_commission_percent', 'betting_lock_minutes',
          'house_profit_rate', 'lottery_min_bet', 'lottery_max_bet', 'wingo_min_bet',
          'wingo_max_bet', 'mines_min_bet', 'mines_max_bet', 'mines_house_edge',
          'mines_jackpot_min_bet', 'mines_jackpot_pool',
        ].includes(snake)
      ) {
        const raw = String(req.body[snake]).trim();
        if (raw !== '' && Number.isFinite(Number(raw))) {
          setting[camel] = Number(raw);
        }
      } else if (snake === 'bank_ifsc') {
        setting[camel] = String(req.body[snake]).trim().toUpperCase();
      } else {
        setting[camel] = String(req.body[snake]);
      }
    }
  }

      if (setting.maxDeposit < setting.minDeposit) {
    throw new ApiError(422, 'Max deposit must be greater than or equal to Min deposit.');
  }
  if (setting.lotteryMaxBet < setting.lotteryMinBet) {
    throw new ApiError(422, 'Lottery Max bet must be >= Min bet.');
  }
  if (setting.wingoMaxBet < setting.wingoMinBet) {
    throw new ApiError(422, 'WinGo Max bet must be >= Min bet.');
  }

  if (req.file) {
    if (setting.qrCodePath) {
      fs.unlink(path.join(uploadsRoot, setting.qrCodePath), () => {});
    }
    setting.qrCodePath = `qr/${req.file.filename}`;
  }

  await setting.save();
  res.json({
    success: true,
    message: 'Platform & payment settings updated!',
    qr_code_url: toUploadUrl(setting.qrCodePath),
  });
});

export const storeQr = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(422, 'QR image file is required.');
  const rawPlatform = String(req.body.platform || 'other').trim().toLowerCase();
  const platform = rawPlatform === 'google_pay' ? 'gpay' : rawPlatform;
  const meta = QR_META[platform] || QR_META.other;
  const resolvedName =
    platform === 'other'
      ? String(req.body.custom_platform_name || req.body.platform_name || 'UPI QR').trim()
      : String(req.body.platform_name || meta.name).trim();

  const qr = await PaymentQr.create({
    platform,
    platformName: resolvedName || meta.name,
    upiId: String(req.body.upi_id || '').trim(),
    upiName: String(req.body.upi_name || '').trim(),
    qrCodePath: `qr/${req.file.filename}`,
    isActive: true,
    displayOrder: Number(req.body.display_order || 0),
  });
  res.status(201).json({ success: true, message: 'Payment QR added!', qr: formatQr(qr) });
});

export const toggleQr = asyncHandler(async (req, res) => {
  const qr = await PaymentQr.findById(req.params.id);
  if (!qr) throw new ApiError(404, 'QR not found.');
  qr.isActive = !qr.isActive;
  await qr.save();
  res.json({ success: true, is_active: qr.isActive, message: 'QR status updated.' });
});

export const deleteQr = asyncHandler(async (req, res) => {
  const qr = await PaymentQr.findByIdAndDelete(req.params.id);
  if (!qr) throw new ApiError(404, 'Payment QR not found.');
  if (qr.qrCodePath) {
    const absPath = path.join(uploadsRoot, qr.qrCodePath);
    fs.unlink(absPath, () => {});
  }
  res.json({ success: true, message: 'Payment QR deleted.' });
});

export const getDeposits = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'all');
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;

  const filter = { type: 'deposit' };
  if (status !== 'all') filter.status = status;

  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const users = await User.find({ $or: [{ name: regex }, { phone: regex }] }).select('_id');
    const ors = [{ utrNumber: regex }, { accountDetails: regex }, { user: { $in: users.map((u) => u._id) } }];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const [pendingCount, total, deposits] = await Promise.all([
    Transaction.countDocuments({ type: 'deposit', status: 'pending' }),
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .populate('user', 'name phone balance')
      .populate('reviewedBy', 'name')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    pending_count: pendingCount,
    pagination: {
      page,
      per_page: perPage,
      total,
      last_page: Math.max(1, Math.ceil(total / perPage)),
    },
    deposits,
  });
});

export const approveDeposit = asyncHandler(async (req, res) => {
  const tx = await Transaction.findOneAndUpdate(
    { _id: req.params.id, type: 'deposit', status: 'pending' },
    { $set: { status: 'approved', reviewedBy: req.user._id, adminNotes: String(req.body.notes || 'Approved by admin') } },
    { new: true }
  );
  if (!tx) throw new ApiError(404, 'Pending deposit not found.');

  const updatedUser = await User.findOneAndUpdate(
    { _id: tx.user },
    { $inc: { balance: tx.amount } },
    { new: true }
  );

  if (updatedUser) {
    tx.balanceAfter = round2(updatedUser.balance);
    tx.balanceBefore = round2(tx.balanceAfter - tx.amount);
    await tx.save();
  }

  const commission = await processFirstDepositCommission(tx);

  res.json({
    success: true,
    message: commission
      ? `Deposit of ₹${tx.amount} approved & credited! Referral commission of ₹${commission.commissionAmount} credited.`
      : `Deposit of ₹${tx.amount} approved & credited!`,
  });
});

export const rejectDeposit = asyncHandler(async (req, res) => {
  const tx = await Transaction.findOneAndUpdate(
    { _id: req.params.id, type: 'deposit', status: 'pending' },
    { $set: { status: 'rejected', reviewedBy: req.user._id, adminNotes: String(req.body.reason || 'Rejected by admin') } },
    { new: true }
  );
  if (!tx) throw new ApiError(404, 'Pending deposit not found.');
  res.json({ success: true, message: 'Deposit request rejected.' });
});

export const getWithdrawals = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'all');
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;

  const filter = { type: 'withdrawal' };
  if (status !== 'all') filter.status = status;

  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const users = await User.find({ $or: [{ name: regex }, { phone: regex }] }).select('_id');
    const ors = [
      { utrNumber: regex },
      { accountDetails: regex },
      { accountNumber: regex },
      { accountHolderName: regex },
      { user: { $in: users.map((u) => u._id) } },
    ];
    if (mongoose.Types.ObjectId.isValid(search)) ors.push({ _id: search });
    filter.$or = ors;
  }

  const [pendingCount, total, withdrawals] = await Promise.all([
    Transaction.countDocuments({ type: 'withdrawal', status: 'pending' }),
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .populate('user', 'name phone balance')
      .populate('reviewedBy', 'name')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
  ]);

  res.json({
    success: true,
    pending_count: pendingCount,
    pagination: {
      page,
      per_page: perPage,
      total,
      last_page: Math.max(1, Math.ceil(total / perPage)),
    },
    withdrawals,
  });
});

export const approveWithdrawal = asyncHandler(async (req, res) => {
  const utrNumber = req.body.utr_number ? String(req.body.utr_number).trim() : '';
  if (utrNumber) {
    const dup = await Transaction.exists({ utrNumber, _id: { $ne: req.params.id } });
    if (dup) throw new ApiError(422, 'This UTR / reference number has already been recorded.');
  }

  const updateSet = {
    status: 'approved',
    reviewedBy: req.user._id,
    adminNotes: String(req.body.notes || 'Paid by admin'),
  };
  if (utrNumber) updateSet.utrNumber = utrNumber;

  const existing = await Transaction.findOneAndUpdate(
    { _id: req.params.id, type: 'withdrawal', status: 'pending' },
    { $set: updateSet },
    { new: true }
  );
  if (!existing) throw new ApiError(404, 'Pending withdrawal not found or already processed.');

  res.json({ success: true, message: `Withdrawal of ₹${existing.amount} marked as approved!` });
});

export const rejectWithdrawal = asyncHandler(async (req, res) => {
  const tx = await Transaction.findOneAndUpdate(
    { _id: req.params.id, type: 'withdrawal', status: 'pending' },
    { $set: { status: 'rejected', reviewedBy: req.user._id, adminNotes: String(req.body.reason || 'Rejected & refunded') } },
    { new: true }
  );
  if (!tx) throw new ApiError(404, 'Pending withdrawal not found.');

  const updated = await User.findOneAndUpdate({ _id: tx.user }, { $inc: { balance: tx.amount } }, { new: true });
  if (updated) {
    tx.balanceAfter = round2(updated.balance);
    tx.balanceBefore = round2(tx.balanceAfter - tx.amount);
    await tx.save();
  }
  res.json({ success: true, message: `Withdrawal rejected and ₹${tx.amount} refunded to player.` });
});

export const getDailyTransactions = asyncHandler(async (req, res) => {
  const { dateStr: todayStr } = getIstParts();
  const dateStr = String(req.query.date || todayStr);
  const start = istMidnightUtc(dateStr);
  const end = new Date(start.getTime() + 86400000);
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 25;

  // Day-wide summary unaffected by type/status/search filters
  const dayAgg = await Transaction.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    { $group: { _id: { type: '$type', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]);

  const sumD = (type, okStatuses = null) =>
    round2(
      dayAgg
        .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
        .reduce((s, r) => s + Number(r.total || 0), 0)
    );
  const countD = (type, okStatuses = null) =>
    dayAgg
      .filter((r) => r._id.type === type && (!okStatuses || okStatuses.includes(r._id.status)))
      .reduce((s, r) => s + Number(r.count || 0), 0);

  const deposits = sumD('deposit', ['approved', 'completed']);
  const withdrawals = sumD('withdrawal', ['approved', 'completed']);
  const betsPlaced = sumD('bet_placed');
  const betsWon = sumD('bet_won');

  const filter = { createdAt: { $gte: start, $lt: end } };
  if (req.query.type && req.query.type !== 'all') {
    const tParam = String(req.query.type);
    if (['admin_credit', 'admin_debit'].includes(tParam)) filter.type = 'admin_adjustment';
    else filter.type = tParam;
  }
  if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const users = await User.find({ $or: [{ name: regex }, { phone: regex }] }).select('_id');
    filter.$or = [
      { utrNumber: regex },
      { notes: regex },
      { adminNotes: regex },
      { accountDetails: regex },
      { user: { $in: users.map((u) => u._id) } },
    ];
  }

  // Past 14 days breakdown
  const fourteenStart = new Date(istMidnightUtc(todayStr).getTime() - 13 * 86400000);
  const fourteenEnd = new Date(istMidnightUtc(todayStr).getTime() + 86400000);

  const [totalCount, transactions, past14Agg] = await Promise.all([
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .populate('user', 'name phone')
      .populate('reviewedBy', 'name')
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
    Transaction.aggregate([
      { $match: { createdAt: { $gte: fourteenStart, $lt: fourteenEnd } } },
      {
        $group: {
          _id: {
            day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } },
            type: '$type',
            status: '$status',
          },
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const recentDaysMap = {};
  for (let i = 0; i < 14; i += 1) {
    const dt = new Date(istMidnightUtc(todayStr).getTime() - i * 86400000 + 6 * 3600000);
    const { dateStr: dKey } = getIstParts(dt);
    recentDaysMap[dKey] = {
      date: dKey,
      deposits: 0,
      withdrawals: 0,
      bets_placed: 0,
      bets_won: 0,
      net_profit: 0,
      count: 0,
    };
  }
  for (const r of past14Agg) {
    const d = recentDaysMap[r._id.day];
    if (!d) continue;
    d.count += Number(r.count || 0);
    if (r._id.type === 'deposit' && ['approved', 'completed'].includes(r._id.status)) d.deposits += Number(r.total || 0);
    if (r._id.type === 'withdrawal' && ['approved', 'completed'].includes(r._id.status)) d.withdrawals += Number(r.total || 0);
    if (r._id.type === 'bet_placed') d.bets_placed += Number(r.total || 0);
    if (r._id.type === 'bet_won') d.bets_won += Number(r.total || 0);
  }
  const recentDays = Object.values(recentDaysMap).map((d) => ({
    ...d,
    deposits: round2(d.deposits),
    withdrawals: round2(d.withdrawals),
    bets_placed: round2(d.bets_placed),
    bets_won: round2(d.bets_won),
    net_profit: round2(d.bets_placed - d.bets_won),
  }));

  res.json({
    success: true,
    date: dateStr,
    today: todayStr,
    summary: {
      deposits,
      approved_deposits_count: countD('deposit', ['approved', 'completed']),
      pending_deposits_count: countD('deposit', ['pending']),
      withdrawals,
      approved_withdrawals_count: countD('withdrawal', ['approved', 'completed']),
      pending_withdrawals_count: countD('withdrawal', ['pending']),
      bets_placed: betsPlaced,
      bets_placed_count: countD('bet_placed'),
      bets_won: betsWon,
      bets_won_count: countD('bet_won'),
      adjustments: sumD('admin_adjustment'),
      net_cash_flow: round2(deposits - withdrawals),
      net_gaming_revenue: round2(betsPlaced - betsWon),
      count: dayAgg.reduce((s, r) => s + Number(r.count || 0), 0),
    },
    recent_days: recentDays,
    pagination: {
      page,
      per_page: perPage,
      total: totalCount,
      last_page: Math.max(1, Math.ceil(totalCount / perPage)),
    },
    transactions,
  });
});
