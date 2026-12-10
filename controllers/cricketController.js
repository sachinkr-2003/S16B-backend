import mongoose from 'mongoose';
import SportsBet from '../models/SportsBet.js';
import SportsMarket from '../models/SportsMarket.js';
import SportsMatch from '../models/SportsMatch.js';
import SportsRunner from '../models/SportsRunner.js';
import asyncHandler from '../utils/asyncHandler.js';
import { placeBet as enginePlaceBet, syncMatches } from '../services/cricketEngine.js';

const hydrateMatch = async (match) => {
  const markets = await SportsMarket.find({ match: match._id }).sort({ _id: 1 });
  const orderScore = { active: 0, suspended: 1, settled: 2, void: 3 };
  markets.sort((a, b) => (orderScore[a.status] ?? 9) - (orderScore[b.status] ?? 9));

  const hydratedMarkets = await Promise.all(
    markets.map(async (m) => {
      const runners = await SportsRunner.find({ market: m._id }).sort({ _id: 1 });
      return {
        id: String(m._id),
        market_type: m.marketType,
        market_name: m.marketName,
        status: m.status,
        winning_runner_id: m.winningRunner ? String(m.winningRunner) : null,
        runners: runners.map((r) => ({
          id: String(r._id),
          runner_name: r.runnerName,
          back_odds: Number(r.backOdds),
          lay_odds: Number(r.layOdds),
          back_volume: Number(r.backVolume),
          lay_volume: Number(r.layVolume),
          status: r.status,
        })),
      };
    })
  );

  return {
    id: String(match._id),
    external_id: match.externalId,
    series_name: match.seriesName,
    title: match.title,
    match_type: match.matchType,
    status: match.status,
    team_a: match.teamA,
    team_a_short: match.teamAShort,
    team_b: match.teamB,
    team_b_short: match.teamBShort,
    venue: match.venue,
    score_team_a: match.scoreTeamA,
    score_team_b: match.scoreTeamB,
    current_summary: match.currentSummary,
    recent_balls: match.recentBalls,
    winner_team: match.winnerTeam,
    is_live: match.isLive,
    is_featured: match.isFeatured,
    starts_at: match.startsAt,
    meta_data: match.metaData,
    markets: hydratedMarkets,
  };
};

export const getLiveMatches = asyncHandler(async (req, res) => {
  await syncMatches(false);
  const filterParam = String(req.query.filter || 'all');
  const query = {};
  if (filterParam === 'live') query.status = 'live';
  else if (filterParam === 'upcoming') query.status = 'upcoming';
  else if (filterParam === 'completed' || filterParam === 'history') query.status = 'completed';

  const matches = await SportsMatch.find(query).sort({ isLive: -1, _id: -1 }).limit(30);
  const hydrated = await Promise.all(matches.map(hydrateMatch));

  res.json({
    success: true,
    matches: hydrated,
    balance: req.user ? Number(req.user.balance) : 0,
  });
});

export const getMatchDetails = asyncHandler(async (req, res) => {
  await syncMatches(false);
  const idParam = String(req.params.id || '').trim();
  const match = mongoose.Types.ObjectId.isValid(idParam)
    ? await SportsMatch.findById(idParam)
    : await SportsMatch.findOne({ externalId: idParam });
  if (!match) return res.status(404).json({ success: false, message: 'Match not found.' });

  let myBets = [];
  if (req.user) {
    const bets = await SportsBet.find({ user: req.user._id, match: match._id })
      .populate('market', 'marketName')
      .sort({ _id: -1 });
    myBets = bets.map((b) => ({
      id: String(b._id),
      bet_id: b.betId,
      market_name: b.market?.marketName || 'Market',
      bet_type: b.betType,
      runner_name: b.runnerName,
      stake: b.stake,
      odds: b.odds,
      potential_payout: b.potentialPayout,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    }));
  }

  return res.json({
    success: true,
    match: await hydrateMatch(match),
    user_balance: req.user ? Number(req.user.balance) : 0,
    my_bets: myBets,
    server_time: new Date().toISOString(),
  });
});

export const getMyBets = asyncHandler(async (req, res) => {
  if (!req.user) return res.status(401).json({ success: false, bets: [] });
  const bets = await SportsBet.find({ user: req.user._id })
    .populate('match', 'title status')
    .populate('market', 'marketName')
    .sort({ _id: -1 })
    .limit(25);

  return res.json({
    success: true,
    bets: bets.map((b) => ({
      id: String(b._id),
      bet_id: b.betId,
      match_title: b.match?.title || 'Match',
      market_name: b.market?.marketName || 'Market',
      bet_type: b.betType,
      runner_name: b.runnerName,
      stake: b.stake,
      odds: b.odds,
      potential_payout: b.potentialPayout,
      win_amount: b.winAmount,
      status: b.status,
      created_at: b.createdAt,
    })),
    balance: Number(req.user.balance),
  });
});

export const placeBet = asyncHandler(async (req, res) => {
  const { runner_id: runnerId, stake, bet_type: betType } = req.body;
  const result = await enginePlaceBet(req.user, runnerId, Number(stake), betType || 'back');
  if (!result.success) return res.status(422).json(result);
  return res.json(result);
});
