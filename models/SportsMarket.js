import mongoose from 'mongoose';

const sportsMarketSchema = new mongoose.Schema(
  {
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsMatch', required: true, index: true },
    marketType: { type: String, default: 'match_winner' },
    marketName: { type: String, required: true },
    status: { type: String, enum: ['active', 'suspended', 'settling', 'settled', 'void'], default: 'active', index: true },
    winningRunner: { type: mongoose.Schema.Types.ObjectId, ref: 'SportsRunner', default: null },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

sportsMarketSchema.index({ match: 1, marketType: 1, marketName: 1 });

const SportsMarket = mongoose.model('SportsMarket', sportsMarketSchema);

export default SportsMarket;
