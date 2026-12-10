import crypto from 'crypto';
import AdminSetting from '../models/AdminSetting.js';
import ReferralCommission from '../models/ReferralCommission.js';
import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import { round2 } from '../utils/istTime.js';

const maskReferralPhone = (phone, fallbackName) => {
  const digits = String(phone || '').trim();
  if (digits.length >= 4) {
    const stars = '*'.repeat(Math.max(2, digits.length - 4));
    return `${digits.slice(0, 2)}${stars}${digits.slice(-2)}`;
  }
  return fallbackName || 'Player';
};

export const getReferralDashboard = asyncHandler(async (req, res) => {
  const user = req.user;
  if (!user.referralCode) {
    user.referralCode = `REF${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await user.save();
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const perPage = 15;

  const setting = await AdminSetting.getCurrent();
  const commissionPercent = Number(setting.referralCommissionPercent ?? 1);

  const [totalReferrals, friends, commissions] = await Promise.all([
    User.countDocuments({ referredBy: user._id }),
    User.find({ referredBy: user._id })
      .sort({ _id: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .select('name phone createdAt'),
    ReferralCommission.find({ parentUser: user._id }),
  ]);

  const commByChild = new Map(commissions.map((c) => [String(c.childUser), c]));
  const totalCommissionEarned = round2(
    commissions.reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0)
  );

  res.json({
    success: true,
    referral_code: user.referralCode,
    commission_percent: commissionPercent,
    total_referrals: totalReferrals,
    deposited_referrals: commissions.length,
    total_commission_earned: totalCommissionEarned,
    referrals: friends.map((f) => {
      const comm = commByChild.get(String(f._id));
      return {
        id: String(f._id),
        name: f.name,
        phone: maskReferralPhone(f.phone, f.name),
        joined_at: f.createdAt,
        deposited: Boolean(comm),
        deposit_amount: comm ? Number(comm.depositAmount) : 0,
        commission_amount: comm ? Number(comm.commissionAmount) : 0,
        commission_earned: comm ? Number(comm.commissionAmount) : 0,
        commission_percent: comm ? Number(comm.commissionPercent || commissionPercent) : commissionPercent,
      };
    }),
    pagination: {
      page,
      per_page: perPage,
      total: totalReferrals,
      last_page: Math.max(1, Math.ceil(totalReferrals / perPage)),
    },
  });
});
