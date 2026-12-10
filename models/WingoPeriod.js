import mongoose from 'mongoose';

const wingoPeriodSchema = new mongoose.Schema(
  {
    periodId: { type: String, required: true, unique: true, index: true },
    gameType: { type: String, enum: ['30s', '1m', '3m', '5m'], required: true, index: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true, index: true },
    winningNumber: { type: Number, default: null },
    winningColor: { type: String, default: null },
    winningSize: { type: String, default: null },
    status: { type: String, enum: ['betting', 'locked', 'settling', 'completed'], default: 'betting', index: true },
    isManual: { type: Boolean, default: false },
    manualNumber: { type: Number, default: null },
    manualColor: { type: String, default: null },
    manualSize: { type: String, default: null },
    totalBetsCount: { type: Number, default: 0 },
    totalBetAmount: { type: Number, default: 0 },
    totalPayoutAmount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

wingoPeriodSchema.statics.getAttributesForNumber = function getAttributesForNumber(num) {
  const n = Number(num);
  const size = n >= 5 ? 'big' : 'small';
  let color = 'red';
  if (n === 0) color = 'red_violet';
  else if (n === 5) color = 'green_violet';
  else if ([1, 3, 7, 9].includes(n)) color = 'green';
  return { number: n, color, size };
};

const WingoPeriod = mongoose.model('WingoPeriod', wingoPeriodSchema);

export default WingoPeriod;
