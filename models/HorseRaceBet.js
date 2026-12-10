import mongoose from 'mongoose';

const horseRaceBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roundId: { type: String, required: true, index: true },
    horseId: { type: Number, required: true },
    horseName: { type: String, required: true },
    betType: { type: String, enum: ['win', 'place', 'show'], default: 'win' },
    betAmount: { type: Number, required: true },
    odds: { type: Number, required: true },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
  },
  { timestamps: true }
);

const HorseRaceBet = mongoose.model('HorseRaceBet', horseRaceBetSchema);

export default HorseRaceBet;
