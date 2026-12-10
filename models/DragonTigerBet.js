import mongoose from 'mongoose';

const dragonTigerBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roundId: { type: String, required: true, index: true },
    betType: { type: String, required: true },
    betAmount: { type: Number, required: true },
    odds: { type: Number, default: 1.95 },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['pending', 'won', 'lost', 'refunded', 'cancelled'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true }
);

const DragonTigerBet = mongoose.model('DragonTigerBet', dragonTigerBetSchema);

export default DragonTigerBet;
