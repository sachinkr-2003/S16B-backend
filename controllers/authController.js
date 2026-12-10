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
