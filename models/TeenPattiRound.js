import mongoose from 'mongoose';

const teenPattiRoundSchema = new mongoose.Schema(
  {
    roundId: { type: String, required: true, unique: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    playerACards: { type: [mongoose.Schema.Types.Mixed], default: [] },
    playerBCards: { type: [mongoose.Schema.Types.Mixed], default: [] },
    playerARankType: { type: String, default: null },
    playerBRankType: { type: String, default: null },
    playerARankTitle: { type: String, default: null },
    playerBRankTitle: { type: String, default: null },
    winner: { type: String, enum: ['player_a', 'player_b', 'tie', null], default: null },
    status: { type: String, enum: ['betting', 'dealing', 'settling', 'completed'], default: 'betting', index: true },
    isManual: { type: Boolean, default: false },
    manualWinner: { type: String, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const TeenPattiRound = mongoose.model('TeenPattiRound', teenPattiRoundSchema);

export default TeenPattiRound;
