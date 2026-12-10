import mongoose from 'mongoose';

const andarBaharBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roundId: { type: String, required: true, index: true },
    betType: { type: String, enum: ['main', 'cards_range'], default: 'main' },
    betSelection: { type: String, required: true },
    amount: { type: Number, required: true },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
  },
  { timestamps: true }
);

const AndarBaharBet = mongoose.model('AndarBaharBet', andarBaharBetSchema);

export default AndarBaharBet;
