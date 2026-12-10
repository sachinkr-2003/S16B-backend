import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import AdminRole from '../models/AdminRole.js';
import User from '../models/User.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';

const extractToken = (req) => {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  if (req.query?.token) return String(req.query.token);
  return null;
};

export const protect = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new ApiError(401, 'Please login to continue.');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Session expired or invalid token.');
  }

  const user = await User.findById(decoded.id).populate('adminRole');
  if (!user) {
    throw new ApiError(401, 'Account not found.');
  }
  if (user.status !== 'active') {
    throw new ApiError(403, 'Your account has been suspended or banned.');
  }

  if (user.role === 'admin' && !user.adminRole) {
    const superRole = (await AdminRole.findOne({ slug: 'super-admin' })) || (await AdminRole.ensureDefaults());
    if (superRole) {
      await User.updateOne({ _id: user._id, adminRole: null }, { $set: { adminRole: superRole._id } });
      user.adminRole = superRole;
    }
  }

  req.user = user;
  next();
});

export const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    const user = await User.findById(decoded.id).populate('adminRole');
    req.user = user && user.status === 'active' ? user : null;
  } catch {
    req.user = null;
  }
  return next();
});

export const adminOnly = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return next(new ApiError(403, 'Access denied: Administrator privileges required.'));
  }
  return next();
};

export const requirePermission = (permission) => (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return next(new ApiError(403, 'Administrator access required.'));
  }
  if (!req.user.hasPermission(permission)) {
    return next(new ApiError(403, `Permission denied: requires ${permission}`));
  }
  return next();
};
