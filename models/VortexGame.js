import mongoose from 'mongoose';

const vortexGameSchema = new mongoose.Schema(
  {
    gameId: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    betAmount: { type: Number, required: true },
    remainingBetAmount: { type: Number, required: true },
    currentRing: { type: Number, default: 1 },
    currentMultiplier: { type: Number, default: 1.0 },
    payoutAmount: { type: Number, default: 0 },
    partCashoutAmount: { type: Number, default: 0 },
    partCashedOut: { type: Boolean, default: false },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    spinHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    status: { type: String, enum: ['active', 'cashed_out', 'busted'], default: 'active', index: true },
    serverSeed: { type: String, default: null },
    seedHash: { type: String, default: null },
    cashedOutAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const VortexGame = mongoose.model('VortexGame', vortexGameSchema);

export default VortexGame;
