import AdminSetting from '../models/AdminSetting.js';
import PaymentQr from '../models/PaymentQr.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { round2 } from '../utils/istTime.js';

const QR_META = {
  gpay: { name: 'Google Pay', icon: 'fa-brands fa-google-pay', badge: '#1a73e8' },
  google_pay: { name: 'Google Pay', icon: 'fa-brands fa-google-pay', badge: '#1a73e8' },
  phonepe: { name: 'PhonePe', icon: 'fa-solid fa-mobile-screen-button', badge: '#5f259f' },
  paytm: { name: 'Paytm', icon: 'fa-solid fa-wallet', badge: '#00baf2' },
  bhim: { name: 'BHIM UPI', icon: 'fa-solid fa-building-columns', badge: '#00796b' },
  navi: { name: 'Navi UPI', icon: 'fa-solid fa-qrcode', badge: '#00b386' },
  amazon_pay: { name: 'Amazon Pay', icon: 'fa-brands fa-amazon-pay', badge: '#ff9900' },
  cred: { name: 'CRED Pay', icon: 'fa-solid fa-bolt', badge: '#111827' },
  other: { name: 'Other UPI QR', icon: 'fa-solid fa-qrcode', badge: '#6366f1' },
};

const dynamicQrFallback = (upiId, upiName) => {
  const pa = encodeURIComponent(upiId || 's16b@upi');
  const pn = encodeURIComponent(upiName || 'S16B');
  return `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(`upi://pay?pa=${pa}&pn=${pn}`)}`;
};

const verifyUserPaymentPassword = async (userId, rawPaymentPassword) => {
  const userWithPin = await User.findById(userId).select('+paymentPassword');
  if (!userWithPin) {
    throw new ApiError(404, 'Account not found.');
  }
  if (!userWithPin.hasPaymentPassword || !userWithPin.paymentPassword) {
    throw new ApiError(
      422,
      'Please create your Payment Password first before making a payment.'
    );
  }
  const candidate = String(rawPaymentPassword || '');
  if (!candidate) {
    throw new ApiError(422, 'Please enter your Payment Password to verify this transaction.');
  }
  const matched = await userWithPin.matchPaymentPassword(candidate);
  if (!matched) {
    throw new ApiError(401, 'Incorrect Payment Password. Please check and try again.');
  }
};

export const getBalance = asyncHandler(async (req, res) => {
  res.json({ success: true, balance: Number(req.user.balance) });
});

export const getDepositInfo = asyncHandler(async (req, res) => {
  const [setting, qrs, recentDeposits] = await Promise.all([
    AdminSetting.getCurrent(),
    PaymentQr.find({ isActive: true }).sort({ displayOrder: 1, _id: 1 }),
    Transaction.find({ user: req.user._id, type: 'deposit' }).sort({ _id: -1 }).limit(15),
  ]);

  const defaultQrUrl = setting.qrCodePath
    ? `/uploads/${String(setting.qrCodePath).replace(/\\/g, '/').replace(/^\/+/, '')}`
    : dynamicQrFallback(setting.upiId, setting.upiName);

  res.json({
    success: true,
    balance: Number(req.user.balance),
    has_payment_password: Boolean(req.user.hasPaymentPassword),
    min_deposit: Number(setting.minDeposit ?? 100),
    max_deposit: Number(setting.maxDeposit ?? 50000),
    upi_id: setting.upiId || '',
    upi_name: setting.upiName || '',
    business_name: setting.businessName || setting.upiName || setting.siteName || 'S16B',
    bank_account_number: setting.bankAccountNumber || '',
    bank_ifsc: setting.bankIfsc || '',
    bank_name: setting.bankName || '',
    default_qr_url: defaultQrUrl,
    has_custom_qr: Boolean(setting.qrCodePath),
    instructions: setting.instructions || '',
    payment_qrs: qrs.map((q) => {
      const meta = QR_META[q.platform] || QR_META.other;
      return {
        id: String(q._id),
        platform: q.platform,
        platform_name: q.platformName || meta.name,
        icon_class: meta.icon,
        badge_color: meta.badge,
        upi_id: q.upiId || '',
        upi_name: q.upiName || '',
        qr_code_url: q.qrCodePath
          ? `/uploads/${String(q.qrCodePath).replace(/\\/g, '/').replace(/^\/+/, '')}`
          : dynamicQrFallback(q.upiId || setting.upiId, q.upiName || q.platformName),
      };
    }),
    recent_deposits: recentDeposits,
  });
});

export const submitDeposit = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const minDeposit = Number(setting.minDeposit ?? 100);
  const maxDeposit = Number(setting.maxDeposit ?? 50000);
  const amount = round2(req.body.amount);
  const utrNumber = String(req.body.utr_number || '').trim();

  if (!Number.isFinite(amount) || amount < minDeposit || amount > maxDeposit) {
    throw new ApiError(422, `Deposit amount must be between ₹${minDeposit} and ₹${maxDeposit}.`);
  }
  if (utrNumber.length < 8 || utrNumber.length > 30) {
    throw new ApiError(422, 'UTR / Reference number must be between 8 and 30 characters.');
  }
  if (!req.file) {
    throw new ApiError(422, 'Payment screenshot proof is required.');
  }

  await verifyUserPaymentPassword(req.user._id, req.body.payment_password);

  const dupUtr = await Transaction.findOne({ utrNumber });
  if (dupUtr) {
    throw new ApiError(422, 'This UTR number has already been submitted.');
  }

  let selectedQr = null;
  if (req.body.payment_qr_id) {
    selectedQr = await PaymentQr.findById(req.body.payment_qr_id).catch(() => null);
  }

  const rawPlatform = selectedQr?.platformName || String(req.body.payment_platform || 'UPI').trim();
  const paymentMethod = rawPlatform.toLowerCase().includes('qr') ? rawPlatform : `${rawPlatform} QR`;
  const accountDetails = selectedQr
    ? `Platform QR: ${selectedQr.platformName} | Payee: ${selectedQr.upiName || '-'} | UPI: ${selectedQr.upiId || '-'}`
    : `Payee: ${setting.upiName || setting.businessName || '-'} | UPI: ${setting.upiId || '-'}`;

  const screenshotPath = `proofs/${req.file.filename}`;
  const bal = Number(req.user.balance);

  const tx = await Transaction.create({
    user: req.user._id,
    type: 'deposit',
    amount,
    balanceBefore: bal,
    balanceAfter: bal,
    utrNumber,
    screenshotPath,
    paymentMethod,
    accountDetails,
    status: 'pending',
    notes: selectedQr ? `Deposit via ${selectedQr.platformName} QR` : 'Deposit request submitted',
  });

  res.status(201).json({
    success: true,
    message: 'Deposit request submitted! Balance will be credited after admin verification.',
    transaction: tx,
  });
});

export const getWithdrawInfo = asyncHandler(async (req, res) => {
  const [setting, recentWithdrawals] = await Promise.all([
    AdminSetting.getCurrent(),
    Transaction.find({ user: req.user._id, type: 'withdrawal' }).sort({ _id: -1 }).limit(15),
  ]);

  res.json({
    success: true,
    balance: Number(req.user.balance),
    has_payment_password: Boolean(req.user.hasPaymentPassword),
    min_withdrawal: Number(setting.minWithdrawal ?? 200),
    recent_withdrawals: recentWithdrawals,
  });
});

export const submitWithdrawal = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const minWithdrawal = Number(setting.minWithdrawal ?? 200);
  const amount = round2(req.body.amount);

  if (!Number.isFinite(amount) || amount < minWithdrawal) {
    throw new ApiError(422, `Minimum withdrawal amount is ₹${minWithdrawal}.`);
  }

  const upiId = String(req.body.upi_id || '').trim();
  const holderName = String(req.body.account_holder_name || '').trim();
  const accNumber = String(req.body.account_number || '').trim();
  const ifscCode = String(req.body.ifsc_code || '').trim().toUpperCase();
  const extraRemarks = String(req.body.account_details || '').trim();
  const hasBank = Boolean(holderName && accNumber && ifscCode);

  if (!req.file && !upiId && !hasBank) {
    throw new ApiError(
      422,
      'Please upload your Payment QR Code or enter UPI ID / complete Bank Account details.'
    );
  }

  await verifyUserPaymentPassword(req.user._id, req.body.payment_password);

  const updatedUser = await User.findOneAndUpdate(
    { _id: req.user._id, balance: { $gte: amount } },
    { $inc: { balance: -amount } },
    { new: true }
  );
  if (!updatedUser) {
    throw new ApiError(422, 'Insufficient wallet balance.');
  }

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter + amount);
  const userQrPath = req.file ? `proofs/user_qr/${req.file.filename}` : null;

  const detailParts = [];
  if (upiId) detailParts.push(`UPI: ${upiId}`);
  if (holderName) detailParts.push(`Name: ${holderName}`);
  if (accNumber) detailParts.push(`Acc: ${accNumber}`);
  if (ifscCode) detailParts.push(`IFSC: ${ifscCode}`);
  if (extraRemarks) detailParts.push(`Note: ${extraRemarks}`);

  const tx = await Transaction.create({
    user: updatedUser._id,
    type: 'withdrawal',
    amount,
    balanceBefore,
    balanceAfter,
    userQrPath,
    paymentMethod: userQrPath ? 'UPI QR' : hasBank ? 'BANK' : 'UPI',
    accountHolderName: holderName,
    accountNumber: accNumber,
    ifscCode,
    accountDetails: detailParts.join(' | '),
    status: 'pending',
    notes: 'Withdrawal request submitted',
  });

  res.status(201).json({
    success: true,
    message: 'Withdrawal request submitted! Amount deducted and queued for payout.',
    new_balance: balanceAfter,
    transaction: tx,
  });
});

export const getTransactions = asyncHandler(async (req, res) => {
  const flow = String(req.query.flow || 'all');
  const type = String(req.query.type || 'all');
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, Number.parseInt(req.query.per_page, 10) || 20));
  const filter = { user: req.user._id };

  if (type !== 'all') {
    filter.type = type;
  } else if (flow === 'credit') {
    filter.type = { $in: ['deposit', 'bet_won', 'bet_refund'] };
  } else if (flow === 'debit') {
    filter.type = { $in: ['withdrawal', 'bet_placed'] };
  }

  const [total, transactions, allNonRejected] = await Promise.all([
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage),
    Transaction.find({ user: req.user._id, status: { $ne: 'rejected' } }).select(
      'type amount balanceBefore balanceAfter'
    ),
  ]);

  let totalCredits = 0;
  let totalDebits = 0;
  for (const t of allNonRejected) {
    if (
      ['deposit', 'bet_won', 'bet_refund'].includes(t.type) ||
      (t.type === 'admin_adjustment' && Number(t.balanceAfter) >= Number(t.balanceBefore))
    ) {
      totalCredits += Number(t.amount);
    } else {
      totalDebits += Number(t.amount);
    }
  }

  res.json({
    success: true,
    balance: Number(req.user.balance),
    total_credits: round2(totalCredits),
    total_debits: round2(totalDebits),
    transactions,
    pagination: {
      page,
      per_page: perPage,
      total,
      last_page: Math.max(1, Math.ceil(total / perPage)),
    },
  });
});
