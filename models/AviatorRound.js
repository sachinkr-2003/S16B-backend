import mongoose from 'mongoose';

const aviatorRoundSchema = new mongoose.Schema(
  {
    roundId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    startTime: {
      type: Date,
      required: true,
    },
    flightStartTime: {
      type: Date,
      required: true,
    },
    crashTime: {
      type: Date,
      required: true,
    },
    endTime: {
      type: Date,
      required: true,
      index: true,
    },
    crashMultiplier: {
      type: Number,
      required: true,
      default: 1.0,
    },
    status: {
      type: String,
      enum: ['betting', 'flying', 'crashed', 'completed'],
      default: 'betting',
      index: true,
    },
    isManual: {
      type: Boolean,
      default: false,
    },
    manualCrashMultiplier: {
      type: Number,
      default: null,
    },
    seedHash: {
      type: String,
      default: null,
    },
    totalBetsCount: {
      type: Number,
      default: 0,
    },
    totalBetAmount: {
      type: Number,
      default: 0,
    },
    totalPayoutAmount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const AviatorRound = mongoose.model('AviatorRound', aviatorRoundSchema);

export default AviatorRound;
