import mongoose from 'mongoose';

const rouletteBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roundId: { type: String, required: true, index: true },
    betType: { type: String, required: true },
    betValue: { type: String, required: true },
    betAmount: { type: Number, required: true },
    odds: { type: Number, required: true },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
  },
  { timestamps: true }
);

const RouletteBet = mongoose.model('RouletteBet', rouletteBetSchema);

export default RouletteBet;
