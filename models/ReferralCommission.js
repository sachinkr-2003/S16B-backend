import mongoose from 'mongoose';

const referralCommissionSchema = new mongoose.Schema(
  {
    parentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    childUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    depositTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true },
    depositAmount: { type: Number, required: true },
    commissionPercent: { type: Number, required: true },
    commissionAmount: { type: Number, required: true },
    status: { type: String, default: 'credited' },
  },
  { timestamps: true }
);

const ReferralCommission = mongoose.model('ReferralCommission', referralCommissionSchema);

export default ReferralCommission;
