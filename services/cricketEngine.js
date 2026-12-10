import crypto from 'crypto';
import mongoose from 'mongoose';
import AdminSetting from '../models/AdminSetting.js';
import SportsBet from '../models/SportsBet.js';
import SportsMarket from '../models/SportsMarket.js';
import SportsMatch from '../models/SportsMatch.js';
import SportsRunner from '../models/SportsRunner.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { getMatchesFromSource } from './cricketApiService.js';
import { calculatePayout } from './gamePayoutService.js';
import { selectWinningOutcome, shouldHouseWin } from './houseProfitService.js';
import { round2 } from '../utils/istTime.js';

export const settleMarket = async (marketId, winningRunnerId) => {
  const preCheck = await SportsMarket.findById(marketId);
  if (!preCheck) return { success: false, message: 'Market not found.' };
  if (preCheck.status === 'settled') return { success: false, message: 'Market already settled.' };

  const winningRunner = await SportsRunner.findOne({ _id: winningRunnerId, market: preCheck._id });
  if (!winningRunner) {
    return { success: false, message: 'Winning runner does not belong to this market.' };
  }

  const market = await SportsMarket.findOneAndUpdate(
    { _id: marketId, status: { $nin: ['settling', 'settled'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!market) return { success: false, message: 'Market already being settled or settled.' };

  await SportsRunner.updateMany(
    { market: market._id, _id: { $ne: winningRunner._id } },
    { $set: { status: 'loser' } }
  );
  winningRunner.status = 'winner';
  await winningRunner.save();

  const pendingBets = await SportsBet.find({ market: market._id, status: 'pending' });
  let settledCount = 0;

  for (const bet of pendingBets) {
    const isWin =
      bet.betType === 'back'
        ? String(bet.runner) === String(winningRunner._id)
        : String(bet.runner) !== String(winningRunner._id);

    if (isWin) {
      const payout = await calculatePayout(bet.stake, bet.odds);
      const lockedBet = await SportsBet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        {
          $set: {
            status: 'won',
            winAmount: payout.playerPayout,
            commissionAmount: payout.commissionAmount,
            settledAt: new Date(),
          },
        },
        { new: true }
      );
      if (!lockedBet) continue;

      const updatedUser = await User.findOneAndUpdate(
        { _id: lockedBet.user },
        { $inc: { balance: payout.playerPayout } },
        { new: true }
      );
      if (updatedUser) {
        const balanceAfter = round2(updatedUser.balance);
        const balanceBefore = round2(balanceAfter - payout.playerPayout);
        await Transaction.create({
          user: updatedUser._id,
          type: 'bet_won',
          amount: payout.playerPayout,
          balanceBefore,
          balanceAfter,
          status: 'completed',
          notes: `Cricket Bet Won ₹${payout.playerPayout} (${lockedBet.runnerName})`,
        });
      }
    } else {
      await SportsBet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0, settledAt: new Date() } }
      );
    }
    settledCount += 1;
  }

  market.status = 'settled';
  market.winningRunner = winningRunner._id;
  market.settledAt = new Date();
  await market.save();

  return { success: true, message: `Market settled (${settledCount} bets processed).` };
};

const pickWinningRunnerForMarket = async (market, defaultRunnerId) => {
  const setting = await AdminSetting.getCurrent();
  const pendingBets = await SportsBet.find({ market: market._id, status: 'pending' });
  if (!pendingBets.length || !(await shouldHouseWin(setting))) {
    return defaultRunnerId;
  }

  const runners = await SportsRunner.find({ market: market._id });
  const candidates = runners.map((r) => String(r._id));
  const payoutMap = {};
  const betsMap = {};

  for (const r of runners) {
    const rid = String(r._id);
    let payout = 0;
    let stake = 0;
    for (const b of pendingBets) {
      const matches =
        b.betType === 'back' ? String(b.runner) === rid : String(b.runner) !== rid;
      if (matches) {
        payout += Number(b.stake) * Number(b.odds);
        stake += Number(b.stake);
      }
    }
    payoutMap[rid] = round2(payout);
    betsMap[rid] = round2(stake);
  }

  return selectWinningOutcome(candidates, payoutMap, betsMap, true);
};

export const syncMatches = async (forceRefresh = false) => {
  const sourceMatches = await getMatchesFromSource(forceRefresh);

  for (const sm of sourceMatches) {
    const match = await SportsMatch.findOneAndUpdate(
      { externalId: sm.external_id },
      {
        $set: {
          seriesName: sm.series_name || '',
          title: sm.title,
          matchType: sm.match_type || 't20',
          status: sm.status || 'upcoming',
          teamA: sm.team_a,
          teamAShort: sm.team_a_short || 'TMA',
          teamB: sm.team_b,
          teamBShort: sm.team_b_short || 'TMB',
          venue: sm.venue || '',
          scoreTeamA: sm.score_team_a || '',
          scoreTeamB: sm.score_team_b || '',
          currentSummary: sm.current_summary || '',
          recentBalls: sm.recent_balls || [],
          winnerTeam: sm.winner_team || null,
          isLive: Boolean(sm.is_live),
          isFeatured: Boolean(sm.is_featured),
          startsAt: sm.starts_at || null,
          metaData: sm.meta_data || {},
        },
      },
      { upsert: true, new: true }
    );

    const incomingNextBall = (sm.markets || []).find((m) => m.market_type === 'next_ball');
    if (incomingNextBall) {
      const staleNextBalls = await SportsMarket.find({
        match: match._id,
        marketType: 'next_ball',
        status: { $ne: 'settled' },
        marketName: { $ne: incomingNextBall.market_name },
      });
      for (const stale of staleNextBalls) {
        const runners = await SportsRunner.find({ market: stale._id });
        if (runners.length) {
          const outcomePrefix = String(sm.last_ball_outcome || '0');
          const matched = runners.find((r) => r.runnerName.startsWith(outcomePrefix)) || runners[0];
          const chosenId = await pickWinningRunnerForMarket(stale, matched._id);
          await settleMarket(stale._id, chosenId);
        }
      }
    }

    const incomingOverRuns = (sm.markets || []).find((m) => m.market_type === 'over_runs');
    if (incomingOverRuns) {
      const staleOverMarkets = await SportsMarket.find({
        match: match._id,
        marketType: 'over_runs',
        status: { $ne: 'settled' },
        marketName: { $ne: incomingOverRuns.market_name },
      });
      for (const stale of staleOverMarkets) {
        const runners = await SportsRunner.find({ market: stale._id });
        if (runners.length) {
          const chosenId = await pickWinningRunnerForMarket(stale, runners[0]._id);
          await settleMarket(stale._id, chosenId);
        }
      }
    }

    for (const mSpec of sm.markets || []) {
      const existingMarket = await SportsMarket.findOne({
        match: match._id,
        marketType: mSpec.market_type,
        marketName: mSpec.market_name,
      });
      if (existingMarket && existingMarket.status === 'settled') continue;

      const market = await SportsMarket.findOneAndUpdate(
        { match: match._id, marketType: mSpec.market_type, marketName: mSpec.market_name },
        {
          $set: {
            status: mSpec.status || 'active',
          },
          $setOnInsert: {
            match: match._id,
            marketType: mSpec.market_type,
            marketName: mSpec.market_name,
          },
        },
        { upsert: true, new: true }
      );

      for (const rSpec of mSpec.runners || []) {
        await SportsRunner.findOneAndUpdate(
          { market: market._id, runnerName: rSpec.runner_name },
          {
            $set: {
              backOdds: Number(rSpec.back_odds || 1.9),
              layOdds: Number(rSpec.lay_odds || 1.95),
            },
            $setOnInsert: {
              market: market._id,
              runnerName: rSpec.runner_name,
              status: 'active',
            },
          },
          { upsert: true, new: true }
        );
      }

      if (match.status === 'completed' && match.winnerTeam && market.marketType === 'match_winner') {
        const runners = await SportsRunner.find({ market: market._id });
        const matched = runners.find(
          (r) => r.runnerName.toLowerCase() === match.winnerTeam.toLowerCase()
        );
        if (matched) {
          const chosenId = await pickWinningRunnerForMarket(market, matched._id);
          await settleMarket(market._id, chosenId);
        }
      }
    }
  }

  return sourceMatches.length;
};

export const placeBet = async (user, runnerId, stakeInput, betTypeInput = 'back') => {
  if (!runnerId || !mongoose.Types.ObjectId.isValid(runnerId)) {
    return { success: false, message: 'Invalid runner selected.' };
  }
  const stake = round2(stakeInput);
  if (!Number.isFinite(stake) || stake < 10 || stake > 100000) {
    return { success: false, message: 'Stake must be between ₹10 and ₹1,00,000.' };
  }

  const runner = await SportsRunner.findById(runnerId);
  if (!runner) return { success: false, message: 'Runner not found.' };

  const market = await SportsMarket.findById(runner.market);
  if (!market || market.status !== 'active') {
    return { success: false, message: 'Market is currently suspended or closed.' };
  }

  const match = await SportsMatch.findById(market.match);
  if (!match || ['completed', 'cancelled'].includes(match.status)) {
    return { success: false, message: 'Match is already completed or cancelled.' };
  }

  const betType = String(betTypeInput).toLowerCase() === 'lay' ? 'lay' : 'back';
  const odds = betType === 'lay' ? Number(runner.layOdds || runner.backOdds) : Number(runner.backOdds);
  const potentialPayout = round2(stake * odds);

  const updatedUser = await User.findOneAndUpdate(
    { _id: user._id, balance: { $gte: stake } },
    { $inc: { balance: -stake } },
    { new: true }
  );
  if (!updatedUser) {
    return { success: false, message: 'Insufficient wallet balance.' };
  }

  const balanceAfter = round2(updatedUser.balance);
  const balanceBefore = round2(balanceAfter + stake);
  const betId = `CRIC_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  await Transaction.create({
    user: updatedUser._id,
    type: 'bet_placed',
    amount: stake,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `Cricket ${betType.toUpperCase()} ₹${stake} on ${runner.runnerName} (${match.title})`,
  });

  await SportsRunner.updateOne(
    { _id: runner._id },
    { $inc: betType === 'lay' ? { layVolume: stake } : { backVolume: stake } }
  );

  const bet = await SportsBet.create({
    betId,
    user: updatedUser._id,
    match: match._id,
    market: market._id,
    runner: runner._id,
    betType,
    runnerName: runner.runnerName,
    stake,
    odds,
    potentialPayout,
    status: 'pending',
  });

  return {
    success: true,
    message: 'Cricket bet placed successfully!',
    bet: {
      id: String(bet._id),
      bet_id: bet.betId,
      bet_type: bet.betType,
      runner_name: bet.runnerName,
      stake: bet.stake,
      odds: bet.odds,
      potential_payout: bet.potentialPayout,
      status: bet.status,
    },
    new_balance: balanceAfter,
  };
};
