import mongoose from 'mongoose';

const dragonTigerRoundSchema = new mongoose.Schema(
  {
    roundId: { type: String, required: true, unique: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    dragonCard: { type: mongoose.Schema.Types.Mixed, default: null },
    tigerCard: { type: mongoose.Schema.Types.Mixed, default: null },
    winner: { type: String, enum: ['dragon', 'tiger', 'tie', 'suited_tie', null], default: null },
    status: { type: String, enum: ['betting', 'dealing', 'settling', 'completed'], default: 'betting', index: true },
    isManual: { type: Boolean, default: false },
    manualWinner: { type: String, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const DragonTigerRound = mongoose.model('DragonTigerRound', dragonTigerRoundSchema);

export default DragonTigerRound;
