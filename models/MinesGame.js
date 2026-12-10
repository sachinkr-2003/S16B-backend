import mongoose from 'mongoose';

const minesGameSchema = new mongoose.Schema(
  {
    gameId: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    betAmount: { type: Number, required: true },
    minesCount: { type: Number, required: true, min: 3, max: 24 },
    minePositions: { type: [Number], required: true },
    openedTiles: { type: [Number], default: [] },
    currentStep: { type: Number, default: 0 },
    currentMultiplier: { type: Number, default: 1.0 },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    jackpotPosition: { type: Number, default: null },
    isJackpotWin: { type: Boolean, default: false },
    jackpotWinAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['active', 'cashed_out', 'exploded'], default: 'active', index: true },
    serverSeed: { type: String, required: true },
    seedHash: { type: String, required: true },
    cashedOutAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const MinesGame = mongoose.model('MinesGame', minesGameSchema);

export default MinesGame;
