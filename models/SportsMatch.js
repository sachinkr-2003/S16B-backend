import mongoose from 'mongoose';

const sportsMatchSchema = new mongoose.Schema(
  {
    externalId: { type: String, required: true, unique: true, index: true },
    sport: { type: String, default: 'cricket', index: true },
    seriesName: { type: String, default: '' },
    title: { type: String, required: true },
    matchType: { type: String, default: 't20' },
    status: { type: String, enum: ['upcoming', 'live', 'completed', 'cancelled'], default: 'upcoming', index: true },
    teamA: { type: String, required: true },
    teamAShort: { type: String, default: 'TMA' },
    teamAImg: { type: String, default: '' },
    teamB: { type: String, required: true },
    teamBShort: { type: String, default: 'TMB' },
    teamBImg: { type: String, default: '' },
    venue: { type: String, default: '' },
    scoreTeamA: { type: String, default: '' },
    scoreTeamB: { type: String, default: '' },
    currentSummary: { type: String, default: '' },
    recentBalls: { type: [mongoose.Schema.Types.Mixed], default: [] },
    winnerTeam: { type: String, default: null },
    isLive: { type: Boolean, default: false, index: true },
    isFeatured: { type: Boolean, default: false },
    startsAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
    metaData: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

const SportsMatch = mongoose.model('SportsMatch', sportsMatchSchema);

export default SportsMatch;
