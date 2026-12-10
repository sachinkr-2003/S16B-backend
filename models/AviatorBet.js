import mongoose from 'mongoose';

const aviatorBetSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    roundId: {
      type: String,
      required: true,
      index: true,
    },
    betSlot: {
      type: Number,
      enum: [1, 2],
      default: 1,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    autoCashout: {
      type: Number,
      default: null,
    },
    cashoutMultiplier: {
      type: Number,
      default: null,
    },
    commissionAmount: {
      type: Number,
      default: 0,
    },
    winAmount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['pending', 'cashed_out', 'lost', 'cancelled'],
      default: 'pending',
      index: true,
    },
    cashedOutAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

aviatorBetSchema.index({ roundId: 1, user: 1, betSlot: 1 });

const AviatorBet = mongoose.model('AviatorBet', aviatorBetSchema);

export default AviatorBet;
