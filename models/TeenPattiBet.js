import mongoose from 'mongoose';

const teenPattiBetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roundId: { type: String, required: true, index: true },
    betType: {
      type: String,
      enum: ['player_a', 'player_b', 'tie', 'pair_plus_a', 'pair_plus_b'],
      required: true,
    },
    betAmount: { type: Number, required: true },
    odds: { type: Number, default: 1.95 },
    commissionAmount: { type: Number, default: 0 },
    winAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'won', 'lost', 'cancelled'], default: 'pending', index: true },
  },
  { timestamps: true }
);

const TeenPattiBet = mongoose.model('TeenPattiBet', teenPattiBetSchema);

export default TeenPattiBet;
