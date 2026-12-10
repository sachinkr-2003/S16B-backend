import mongoose from 'mongoose';

const rouletteRoundSchema = new mongoose.Schema(
  {
    roundId: { type: String, required: true, unique: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    winningNumber: { type: Number, default: null },
    winningColor: { type: String, enum: ['red', 'black', 'green', null], default: null },
    wheelIndex: { type: Number, default: null },
    angle: { type: Number, default: null },
    seedHash: { type: String, default: '' },
    status: { type: String, enum: ['betting', 'spinning', 'settling', 'completed'], default: 'betting', index: true },
    isManual: { type: Boolean, default: false },
    manualNumber: { type: Number, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const RouletteRound = mongoose.model('RouletteRound', rouletteRoundSchema);

export default RouletteRound;
