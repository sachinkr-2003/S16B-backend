import AdminSetting from '../models/AdminSetting.js';
import ReferralCommission from '../models/ReferralCommission.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { round2 } from '../utils/istTime.js';

/**
 * Credit 1st-deposit referral bonus to parent referrer when deposit is approved.
 */
export const processFirstDepositCommission = async (depositTx) => {
  if (!depositTx || depositTx.type !== 'deposit' || depositTx.status !== 'approved') {
    return null;
  }

  const child = await User.findById(depositTx.user);
  if (!child || !child.referredBy) return null;

  const alreadyPaid = await ReferralCommission.exists({ childUser: child._id });
  if (alreadyPaid) return null;

  const approvedDepositsCount = await Transaction.countDocuments({
    user: child._id,
    type: 'deposit',
    status: 'approved',
  });
  if (approvedDepositsCount > 1) return null;

  const parent = await User.findById(child.referredBy);
  if (!parent || parent.status === 'banned') return null;

  const setting = await AdminSetting.getCurrent();
  const percent = Number(setting.referralCommissionPercent ?? 1);
  if (percent <= 0) return null;

  const commissionAmount = round2((Number(depositTx.amount) * percent) / 100);
  if (commissionAmount <= 0) return null;

  let commissionRecord;
  try {
    // Claim 1st-deposit referral lock first; unique index on childUser prevents double payout
    commissionRecord = await ReferralCommission.create({
      parentUser: parent._id,
      childUser: child._id,
      depositTransaction: depositTx._id,
      depositAmount: Number(depositTx.amount),
      commissionPercent: percent,
      commissionAmount,
      status: 'credited',
    });
  } catch (err) {
    if (err?.code === 11000) return null;
    throw err;
  }

  let updatedParent;
  try {
    updatedParent = await User.findOneAndUpdate(
      { _id: parent._id },
      { $inc: { balance: commissionAmount } },
      { new: true }
    );

    const balanceAfter = round2(updatedParent.balance);
    const balanceBefore = round2(balanceAfter - commissionAmount);

    await Transaction.create({
      user: parent._id,
      type: 'admin_adjustment',
      amount: commissionAmount,
      balanceBefore,
      balanceAfter,
      paymentMethod: 'REFERRAL_BONUS',
      reviewedBy: depositTx.reviewedBy || null,
      adminNotes: `1st Deposit Referral Commission (${percent}%) from ${child.name}`,
      status: 'approved',
      notes: `Referral bonus (${percent}%) from ${child.name}'s 1st deposit of ₹${Number(depositTx.amount).toFixed(2)}`,
    });
  } catch (err) {
    if (updatedParent) {
      await User.updateOne({ _id: parent._id }, { $inc: { balance: -commissionAmount } }).catch(() => {});
    }
    await ReferralCommission.deleteOne({ _id: commissionRecord._id }).catch(() => {});
    throw err;
  }

  return commissionRecord;
};
