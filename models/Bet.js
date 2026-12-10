import mongoose from 'mongoose';
import { SLOT_KEYS } from './Result.js';

const betSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    resultDate: { type: String, required: true, index: true },
    slotTime: { type: String, required: true, index: true },
    slotKey: { type: String, enum: SLOT_KEYS, required: true },
    chosenNumber: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    winMultiplier: { type: Number, default: 90 },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
    evaluatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

betSchema.index({ resultDate: 1, slotTime: 1, slotKey: 1 });

const Bet = mongoose.model('Bet', betSchema);

export default Bet;
