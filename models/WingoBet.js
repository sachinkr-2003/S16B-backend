import mongoose from 'mongoose';

const wingoBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    periodId: { type: String, required: true, index: true },
    gameType: { type: String, enum: ['30s', '1m', '3m', '5m'], required: true, index: true },
    betType: { type: String, enum: ['number', 'color', 'size', 'combination'], required: true },
    betSelection: { type: String, required: true },
    unitPrice: { type: Number, required: true },
    multiplier: { type: Number, default: 1 },
    amount: { type: Number, required: true },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
  },
  { timestamps: true }
);

const WingoBet = mongoose.model('WingoBet', wingoBetSchema);

export default WingoBet;
