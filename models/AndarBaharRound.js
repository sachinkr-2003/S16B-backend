import mongoose from 'mongoose';

const andarBaharRoundSchema = new mongoose.Schema(
  {
    roundId: { type: String, required: true, unique: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    jokerCard: { type: mongoose.Schema.Types.Mixed, default: null },
    dealtCards: { type: [mongoose.Schema.Types.Mixed], default: [] },
    winningSide: { type: String, enum: ['andar', 'bahar', null], default: null },
    winningCard: { type: mongoose.Schema.Types.Mixed, default: null },
    totalCardsDealt: { type: Number, default: 0 },
    status: { type: String, enum: ['betting', 'dealing', 'settling', 'completed'], default: 'betting', index: true },
    outcomeLocked: { type: Boolean, default: false },
    isManual: { type: Boolean, default: false },
    manualWinningSide: { type: String, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const AndarBaharRound = mongoose.model('AndarBaharRound', andarBaharRoundSchema);

export default AndarBaharRound;
