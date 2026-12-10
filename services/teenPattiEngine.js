import AdminSetting from '../models/AdminSetting.js';
import TeenPattiBet from '../models/TeenPattiBet.js';
import TeenPattiRound from '../models/TeenPattiRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { calculatePayout } from './gamePayoutService.js';
import { selectWinningOutcome, shouldHouseWin } from './houseProfitService.js';
import { getIstParts, istMidnightUtc, round2 } from '../utils/istTime.js';

export const LOCK_COUNTDOWN = 5;

export const PAIR_PLUS_MULTIPLIERS = {
  trio: 40.0,
  pure_sequence: 30.0,
  sequence: 10.0,
  color: 5.0,
  pair: 2.0,
  high_card: 0.0,
};

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const RANK_VAL = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };

const createShuffledDeck = () => {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank, value: RANK_VAL[rank] });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
};

export const evaluateHand = (cards) => {
  const vals = cards.map((c) => c.value).sort((a, b) => b - a);
  const suits = cards.map((c) => c.suit);
  const isFlush = suits[0] === suits[1] && suits[1] === suits[2];

  const isConsecutive = vals[0] - 1 === vals[1] && vals[1] - 1 === vals[2];
  const isA23 = vals[0] === 14 && vals[1] === 3 && vals[2] === 2;
  const isStraight = isConsecutive || isA23;
  const seqHigh = isA23 ? 13.5 : vals[0];

  if (vals[0] === vals[1] && vals[1] === vals[2]) {
    return { tier: 6, type: 'trio', title: 'Trio (Trail)', key: [6, vals[0], 0, 0] };
  }
  if (isFlush && isStraight) {
    return { tier: 5, type: 'pure_sequence', title: 'Pure Sequence', key: [5, seqHigh, 0, 0] };
  }
  if (isStraight) {
    return { tier: 4, type: 'sequence', title: 'Sequence', key: [4, seqHigh, 0, 0] };
  }
  if (isFlush) {
    return { tier: 3, type: 'color', title: 'Color (Flush)', key: [3, ...vals] };
  }
  if (vals[0] === vals[1] || vals[1] === vals[2] || vals[0] === vals[2]) {
    const pairVal = vals[0] === vals[1] ? vals[0] : vals[2];
    const kicker = vals[0] === vals[1] ? vals[2] : vals[0];
    return { tier: 2, type: 'pair', title: 'Pair', key: [2, pairVal, kicker, 0] };
  }
  return { tier: 1, type: 'high_card', title: 'High Card', key: [1, ...vals] };
};

const compareHands = (evalA, evalB) => {
  for (let i = 0; i < 4; i += 1) {
    if (evalA.key[i] > evalB.key[i]) return 1;
    if (evalA.key[i] < evalB.key[i]) return -1;
  }
  return 0;
};

const generateValidDeal = (requestedWinner = null) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const deck = createShuffledDeck();
    let cardsA = deck.slice(0, 3);
    let cardsB = deck.slice(3, 6);
    let evalA = evaluateHand(cardsA);
    let evalB = evaluateHand(cardsB);
    let cmp = compareHands(evalA, evalB);

    if (requestedWinner === 'player_a') {
      if (cmp === -1) {
        [cardsA, cardsB] = [cardsB, cardsA];
        [evalA, evalB] = [evalB, evalA];
        cmp = 1;
      }
      if (cmp === 0) continue;
    } else if (requestedWinner === 'player_b') {
      if (cmp === 1) {
        [cardsA, cardsB] = [cardsB, cardsA];
        [evalA, evalB] = [evalB, evalA];
        cmp = -1;
      }
      if (cmp === 0) continue;
    }

    const winner = cmp === 1 ? 'player_a' : cmp === -1 ? 'player_b' : 'tie';
    return { cardsA, cardsB, evalA, evalB, winner };
  }

  const deck = createShuffledDeck();
  const cardsA = deck.slice(0, 3);
  const cardsB = deck.slice(3, 6);
  const evalA = evaluateHand(cardsA);
  const evalB = evaluateHand(cardsB);
  const cmp = compareHands(evalA, evalB);
  return {
    cardsA,
    cardsB,
    evalA,
    evalB,
    winner: cmp === 1 ? 'player_a' : cmp === -1 ? 'player_b' : 'tie',
  };
};

export const settleRound = async (round) => {
  const claimed = await TeenPattiRound.findOneAndUpdate(
    { _id: round._id, status: { $in: ['betting', 'dealing'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return TeenPattiRound.findById(round._id);

  const setting = await AdminSetting.getCurrent();
  const pendingBets = await TeenPattiBet.find({ roundId: claimed.roundId, status: 'pending' });

  let requestedWinner = null;
  if (claimed.isManual && claimed.manualWinner) {
    requestedWinner = claimed.manualWinner;
  } else if (setting.teenPattiControlMode === 'manual_override' && setting.teenPattiManualWinner) {
    requestedWinner = setting.teenPattiManualWinner;
  } else if (
    setting.teenPattiControlMode === 'house_trap' ||
    (pendingBets.length > 0 && (await shouldHouseWin(setting)))
  ) {
    const payoutMap = { player_a: 0, player_b: 0 };
    for (const b of pendingBets) {
      if (b.betType === 'player_a') payoutMap.player_a += b.betAmount * b.odds;
      if (b.betType === 'player_b') payoutMap.player_b += b.betAmount * b.odds;
    }
    requestedWinner = selectWinningOutcome(['player_a', 'player_b'], payoutMap, {}, true);
  }

  const deal = generateValidDeal(requestedWinner);
  claimed.playerACards = deal.cardsA;
  claimed.playerBCards = deal.cardsB;
  claimed.playerARankType = deal.evalA.type;
  claimed.playerBRankType = deal.evalB.type;
  claimed.playerARankTitle = deal.evalA.title;
  claimed.playerBRankTitle = deal.evalB.title;
  claimed.winner = deal.winner;

  let totalPayout = 0;
  for (const bet of pendingBets) {
    let winMult = 0;
    if (bet.betType === 'player_a') {
      if (deal.winner === 'player_a') winMult = bet.odds;
      else if (deal.winner === 'tie') winMult = 1.0;
    } else if (bet.betType === 'player_b') {
      if (deal.winner === 'player_b') winMult = bet.odds;
      else if (deal.winner === 'tie') winMult = 1.0;
    } else if (bet.betType === 'tie' && deal.winner === 'tie') {
      winMult = bet.odds;
    } else if (bet.betType === 'pair_plus_a') {
      winMult = PAIR_PLUS_MULTIPLIERS[deal.evalA.type] || 0;
    } else if (bet.betType === 'pair_plus_b') {
      winMult = PAIR_PLUS_MULTIPLIERS[deal.evalB.type] || 0;
    }

    if (winMult > 0) {
      const payout = await calculatePayout(bet.betAmount, winMult);
      const lockedBet = await TeenPattiBet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        {
          $set: {
            status: 'won',
            commissionAmount: payout.commissionAmount,
            winAmount: payout.playerPayout,
          },
        },
        { new: true }
      );
      if (!lockedBet) continue;
      totalPayout += payout.playerPayout;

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
          notes: `Teen Patti win ₹${payout.playerPayout} on Round #${claimed.roundId}`,
        });
      }
    } else {
      await TeenPattiBet.updateOne(
        { _id: bet._id, status: 'pending' },
        { $set: { status: 'lost', winAmount: 0 } }
      );
    }
  }

  claimed.totalPayoutAmount = round2(totalPayout);
  claimed.status = 'completed';
  await claimed.save();
  return claimed;
};

export const getCurrentRound = async () => {
  const setting = await AdminSetting.getCurrent();
  const duration = Math.max(15, Number(setting.teenPattiRoundDuration || 25));
  const now = new Date();
  const { ymd, dateStr, secondsSinceMidnight } = getIstParts(now);

  const slotIndex = Math.floor(secondsSinceMidnight / duration) + 1;
  const roundId = `TP${ymd}${String(slotIndex).padStart(5, '0')}`;
  const midnight = istMidnightUtc(dateStr);
  const startTime = new Date(midnight.getTime() + (slotIndex - 1) * duration * 1000);
  const endTime = new Date(startTime.getTime() + duration * 1000);
  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= LOCK_COUNTDOWN;

  const expired = await TeenPattiRound.find({
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const r of expired) {
    await settleRound(r);
  }

  let round = await TeenPattiRound.findOne({ roundId });
  if (!round) {
    round = await TeenPattiRound.create({
      roundId,
      startTime,
      endTime,
      status: isLocked ? 'dealing' : 'betting',
    });
  } else if (isLocked && round.status === 'betting') {
    round.status = 'dealing';
    await round.save();
  }

  return {
    roundModel: round,
    round_id: roundId,
    duration,
    remaining_seconds: remainingSeconds,
    is_locked: isLocked,
    status: round.status,
  };
};

export const placeBet = async (user, betType, amount) => {
  const current = await getCurrentRound();
  if (current.is_locked) {
    return { success: false, message: 'Betting is locked for this round.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.teenPattiMinBet ?? 5);
  const maxBet = Number(setting.teenPattiMaxBet ?? 25000);
  const stake = round2(amount);

  if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
    return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
  }

  const oddsMap = {
    player_a: Number(setting.teenPattiOddsPlayer ?? 1.95),
    player_b: Number(setting.teenPattiOddsPlayer ?? 1.95),
    tie: Number(setting.teenPattiOddsTie ?? 9.0),
    pair_plus_a: 40.0,
    pair_plus_b: 40.0,
  };
  if (!oddsMap[betType]) {
    return { success: false, message: 'Invalid bet type.' };
  }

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

  await Transaction.create({
    user: updatedUser._id,
    type: 'bet_placed',
    amount: stake,
    balanceBefore,
    balanceAfter,
    status: 'completed',
    notes: `Teen Patti bet (${betType}) on Round #${current.round_id}`,
  });

  const bet = await TeenPattiBet.create({
    user: updatedUser._id,
    roundId: current.round_id,
    betType,
    betAmount: stake,
    odds: oddsMap[betType],
  });

  await TeenPattiRound.updateOne(
    { roundId: current.round_id },
    { $inc: { totalBetsCount: 1, totalBetAmount: stake } }
  );

  return {
    success: true,
    message: 'Bet placed successfully!',
    bet: {
      id: String(bet._id),
      bet_type: bet.betType,
      amount: bet.betAmount,
      bet_amount: bet.betAmount,
      odds: bet.odds,
      status: bet.status,
    },
    new_balance: balanceAfter,
  };
};
