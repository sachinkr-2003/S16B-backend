import mongoose from 'mongoose';

const horseRaceRoundSchema = new mongoose.Schema(
  {
    roundId: { type: String, required: true, unique: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    horsesData: { type: [mongoose.Schema.Types.Mixed], default: [] },
    winnerHorseId: { type: Number, default: null },
    secondHorseId: { type: Number, default: null },
    thirdHorseId: { type: Number, default: null },
    raceWaypoints: { type: mongoose.Schema.Types.Mixed, default: null },
    seedHash: { type: String, default: '' },
    status: { type: String, enum: ['betting', 'racing', 'settling', 'completed'], default: 'betting', index: true },
    isManual: { type: Boolean, default: false },
    manualWinnerId: { type: Number, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const HorseRaceRound = mongoose.model('HorseRaceRound', horseRaceRoundSchema);

export default HorseRaceRound;
