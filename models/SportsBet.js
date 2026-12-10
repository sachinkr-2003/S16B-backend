import mongoose from 'mongoose';

const sportsBetSchema = new mongoose.Schema(
  {
    betId: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsMatch', required: true, index: true },
    market: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsMarket', required: true, index: true },
    runner: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsRunner', required: true },
    betType: { type: String, enum: ['back', 'lay'], default: 'back' },
    runnerName: { type: String, required: true },
    stake: { type: Number, required: true },
    odds: { type: Number, required: true },
    potentialPayout: { type: Number, required: true },
    winAmount: { type: Number, default: 0 },
    commissionAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'void', 'cancelled'], default: 'pending', index: true },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const SportsBet = mongoose.model('SportsBet', sportsBetSchema);

export default SportsBet;
