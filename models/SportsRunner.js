import mongoose from 'mongoose';

const sportsRunnerSchema = new mongoose.Schema(
  {
    market: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsMarket', required: true, index: true },
    runnerName: { type: String, required: true },
    backOdds: { type: Number, default: 1.9 },
    layOdds: { type: Number, default: 1.95 },
    backVolume: { type: Number, default: 0 },
    layVolume: { type: Number, default: 0 },
    status: { type: String, enum: ['active', 'winner', 'loser', 'suspended'], default: 'active', index: true },
  },
  { timestamps: true }
);

const SportsRunner = mongoose.model('SportsRunner', sportsRunnerSchema);

export default SportsRunner;
