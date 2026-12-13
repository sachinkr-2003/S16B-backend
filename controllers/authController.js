import AdminRole from '../models/AdminRole.js';
import AdminSetting, { GAME_CATALOG } from '../models/AdminSetting.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import generateToken from '../utils/generateToken.js';

const formatUser = (user) => ({
  id: String(user._id),
  name: user.name,
  username: user.username,
  phone: user.phone,
  email: user.email,
  balance: Number(user.balance),
  role: user.role,
  status: user.status,
  referral_code: user.referralCode,
  has_payment_password: Boolean(user.hasPaymentPassword),
  admin_role: user.adminRole
    ? {
        id: String(user.adminRole._id || user.adminRole),
        name: user.adminRole.name,
        slug: user.adminRole.slug,
        permissions: user.adminRole.permissions || [],
        is_system: Boolean(user.adminRole.isSystem),
      }
    : null,
});

export const getSiteConfig = asyncHandler(async (req, res) => {
  const setting = await AdminSetting.getCurrent();
  const siteName = setting.siteName || 'S16B';

  res.json({
    success: true,
    site_name: siteName,
    support_email: setting.supportEmail,
    game_statuses: setting.getGameStatusesObject(),
    game_catalog: GAME_CATALOG,
  });
});

export const register = asyncHandler(async (req, res) => {
  const { name, phone, email, password, referral_code: referralCode } = req.body;

  if (!name || !password || (!phone && !email)) {
    throw new ApiError(422, 'Name, password, and mobile number or email are required.');
  }
  if (String(password).length < 6) {
    throw new ApiError(422, 'Password must be at least 6 characters.');
  }

  const orConditions = [];
  if (phone) orConditions.push({ phone: String(phone).trim() });
  if (email) orConditions.push({ email: String(email).trim().toLowerCase() });

  const existing = await User.findOne({ $or: orConditions });
  if (existing) {
    throw new ApiError(409, 'An account with this mobile number or email already exists.');
  }

  let referredBy = null;
  if (referralCode) {
    const parent = await User.findOne({ referralCode: String(referralCode).trim().toUpperCase() });
    if (parent) referredBy = parent._id;
  }

  const user = await User.create({
    name: String(name).trim(),
    ...(phone && { phone: String(phone).trim() }),
    ...(email && { email: String(email).trim().toLowerCase() }),
    password,
    balance: 0,
    role: 'user',
    status: 'active',
    referredBy,
  });

  res.status(201).json({
    success: true,
    message: 'Registration successful! Deposit via Wallet to start playing.',
    token: generateToken(user),
    user: formatUser(user),
  });
});

export const login = asyncHandler(async (req, res) => {
  const loginInput = String(req.body.login || '').trim();
  const password = String(req.body.password || '');

  if (!loginInput || !password) {
    throw new ApiError(422, 'Please enter mobile number/email and password.');
  }

  const user = await User.findOne({
    $or: [
      { phone: loginInput },
      { email: loginInput.toLowerCase() },
      { username: loginInput },
    ],
  })
    .select('+password')
    .populate('adminRole');

  if (!user || !(await user.matchPassword(password))) {
    throw new ApiError(401, 'Invalid mobile number/email or password.');
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'Your account has been suspended or banned. Please contact support.');
  }

  const token = generateToken(user, req.body.remember ? '30d' : null);

  res.json({
    success: true,
    message: `Welcome back, ${user.name}!`,
    token,
    user: formatUser(user),
  });
});

export const logout = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    message: 'You have been logged out successfully.',
  });
});

export const adminLogin = asyncHandler(async (req, res) => {
  const loginInput = String(req.body.login || '').trim();
  const password = String(req.body.password || '');

  if (!loginInput || !password) {
    throw new ApiError(422, 'Please enter Administrator ID/Email and password.');
  }

  const user = await User.findOne({
    $or: [
      { phone: loginInput },
      { email: loginInput.toLowerCase() },
      { username: loginInput },
    ],
  })
    .select('+password')
    .populate('adminRole');

  if (!user || !(await user.matchPassword(password))) {
    throw new ApiError(401, 'Invalid administrator credentials.');
  }

  if (user.role !== 'admin') {
    throw new ApiError(403, 'Access Denied: This portal is strictly for administrators.');
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'Your administrator account is suspended.');
  }

  if (!user.adminRole) {
    const superRole = (await AdminRole.findOne({ slug: 'super-admin' })) || (await AdminRole.ensureDefaults());
    if (superRole) {
      await User.updateOne({ _id: user._id, adminRole: null }, { $set: { adminRole: superRole._id } });
      user.adminRole = superRole;
    }
  }

  res.json({
    success: true,
    message: 'Authenticated successfully as Administrator.',
    token: generateToken(user),
    user: formatUser(user),
  });
});

export const getMe = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    user: formatUser(req.user),
  });
});

const updateLoginPasswordForUser = async (userId, body, requireAdmin = false) => {
  const currentPassword = String(body.current_password || '');
  const newPassword = String(body.new_password || '');
  const confirmPassword = String(body.confirm_password || '');

  if (!currentPassword || !newPassword || !confirmPassword) {
    throw new ApiError(422, 'Current password, new password, and confirm password are required.');
  }
  if (newPassword.length < 6) {
    throw new ApiError(422, 'New password must be at least 6 characters.');
  }
  if (newPassword !== confirmPassword) {
    throw new ApiError(422, 'New password and confirm password do not match.');
  }
  if (newPassword === currentPassword) {
    throw new ApiError(422, 'New password must be different from your current password.');
  }

  const user = await User.findById(userId).select('+password').populate('adminRole');
  if (!user) {
    throw new ApiError(404, 'Account not found.');
  }
  if (requireAdmin && user.role !== 'admin') {
    throw new ApiError(403, 'Administrator privileges required.');
  }
  if (!(await user.matchPassword(currentPassword))) {
    throw new ApiError(401, 'Current password is incorrect.');
  }

  user.password = newPassword;
  await user.save();
  return user;
};

export const changePassword = asyncHandler(async (req, res) => {
  await updateLoginPasswordForUser(req.user._id, req.body, false);
  res.json({
    success: true,
    message: 'Login password updated successfully!',
  });
});

export const adminChangePassword = asyncHandler(async (req, res) => {
  await updateLoginPasswordForUser(req.user._id, req.body, true);
  res.json({
    success: true,
    message: 'Administrator password updated successfully!',
  });
});

export const setOrChangePaymentPassword = asyncHandler(async (req, res) => {
  const paymentPassword = String(req.body.payment_password || '');
  const confirmPaymentPassword = String(req.body.confirm_payment_password || '');
  const currentPaymentPassword = String(req.body.current_payment_password || '');
  const loginPassword = String(req.body.login_password || '');

  if (!paymentPassword || !confirmPaymentPassword) {
    throw new ApiError(422, 'Payment password and confirmation are required.');
  }
  if (paymentPassword.length < 4 || paymentPassword.length > 20) {
    throw new ApiError(422, 'Payment password must be between 4 and 20 characters.');
  }
  if (paymentPassword !== confirmPaymentPassword) {
    throw new ApiError(422, 'Payment password and confirmation do not match.');
  }

  const user = await User.findById(req.user._id).select('+password +paymentPassword').populate('adminRole');
  if (!user) {
    throw new ApiError(404, 'Account not found.');
  }

  if (user.hasPaymentPassword || user.paymentPassword) {
    let verified = false;
    if (currentPaymentPassword && (await user.matchPaymentPassword(currentPaymentPassword))) {
      verified = true;
    } else if (loginPassword && (await user.matchPassword(loginPassword))) {
      verified = true;
    }
    if (!verified) {
      throw new ApiError(
        401,
        'Please enter your valid current payment password (or account login password) to update it.'
      );
    }
  } else if (loginPassword) {
    if (!(await user.matchPassword(loginPassword))) {
      throw new ApiError(401, 'Account login password is incorrect.');
    }
  }

  user.paymentPassword = paymentPassword;
  await user.save();

  res.json({
    success: true,
    message: user.hasPaymentPassword
      ? 'Payment password saved successfully! Use it to verify deposits and withdrawals.'
      : 'Payment password updated successfully!',
    user: formatUser(user),
  });
});
