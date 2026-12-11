import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['deposit', 'withdrawal', 'bet_placed', 'bet_won', 'bet_refund', 'admin_adjustment'],
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    utrNumber: {
      type: String,
      trim: true,
      set: (v) => {
        const trimmed = v === null || v === undefined ? '' : String(v).trim();
        return trimmed ? trimmed : undefined;
      },
    },
    screenshotPath: { type: String, default: null },
    userQrPath: { type: String, default: null },
    adminProofPath: { type: String, default: null },
    paymentMethod: { type: String, default: 'UPI' },
    accountDetails: { type: String, default: '' },
    accountHolderName: { type: String, default: '' },
    accountNumber: { type: String, default: '' },
    ifscCode: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'completed'],
      default: 'completed',
      index: true,
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    adminNotes: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

transactionSchema.index(
  { utrNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { utrNumber: { $type: 'string', $gt: '' } },
  }
);

const Transaction = mongoose.model('Transaction', transactionSchema);

export default Transaction;
