import AdminSetting from '../models/AdminSetting.js';
import DragonTigerBet from '../models/DragonTigerBet.js';
import DragonTigerRound from '../models/DragonTigerRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { calculatePayout } from './gamePayoutService.js';
import { selectWinningOutcome, shouldHouseWin } from './houseProfitService.js';
import { getIstParts, round2 } from '../utils/istTime.js';

export const LOCK_COUNTDOWN = 5;
export const ODDS_SIDE_BET = 1.95;

const SUITS = ['S', 'H', 'D', 'C'];
const RANK_LABELS = {
  1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
  8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K',
};

const makeCard = (rankVal, suit) => ({
  rank: RANK_LABELS[rankVal],
  value: rankVal,
  suit,
  color: suit === 'H' || suit === 'D' ? 'red' : 'black',
});

const generateValidDeal = (requestedWinner = null) => {
  const randSuit = () => SUITS[Math.floor(Math.random() * SUITS.length)];

  if (requestedWinner === 'dragon') {
    const rD = Math.floor(Math.random() * 12) + 2;
    const rT = Math.floor(Math.random() * (rD - 1)) + 1;
    return { dragonCard: makeCard(rD, randSuit()), tigerCard: makeCard(rT, randSuit()), winner: 'dragon' };
  }
  if (requestedWinner === 'tiger') {
    const rT = Math.floor(Math.random() * 12) + 2;
    const rD = Math.floor(Math.random() * (rT - 1)) + 1;
    return { dragonCard: makeCard(rD, randSuit()), tigerCard: makeCard(rT, randSuit()), winner: 'tiger' };
  }
  if (requestedWinner === 'tie') {
    const r = Math.floor(Math.random() * 13) + 1;
    const s1 = randSuit();
    const otherSuits = SUITS.filter((s) => s !== s1);
    const s2 = otherSuits[Math.floor(Math.random() * otherSuits.length)];
    return { dragonCard: makeCard(r, s1), tigerCard: makeCard(r, s2), winner: 'tie' };
  }
  if (requestedWinner === 'suited_tie') {
    const r = Math.floor(Math.random() * 13) + 1;
    const s = randSuit();
    return { dragonCard: makeCard(r, s), tigerCard: makeCard(r, s), winner: 'suited_tie' };
  }

  const deck = [];
  for (const s of SUITS) {
    for (let r = 1; r <= 13; r += 1) {
      deck.push(makeCard(r, s));
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const d = deck[0];
  const t = deck[1];
  let winner = 'tie';
  if (d.value > t.value) winner = 'dragon';
  else if (t.value > d.value) winner = 'tiger';
  else if (d.suit === t.suit) winner = 'suited_tie';

  return { dragonCard: d, tigerCard: t, winner };
};

const evaluateSideBet = (side, card) => {
  if (side === 'big') return card.value > 7;
  if (side === 'small') return card.value < 7;
  if (side === 'red') return card.color === 'red';
  if (side === 'black') return card.color === 'black';
  if (side === 'odd') return card.value !== 7 && card.value % 2 === 1;
  if (side === 'even') return card.value % 2 === 0;
  return false;
};

export const settleRound = async (round) => {
  const claimed = await DragonTigerRound.findOneAndUpdate(
    { _id: round._id, status: { $in: ['betting', 'dealing'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return DragonTigerRound.findById(round._id);

  const setting = await AdminSetting.getCurrent();
  const pendingBets = await DragonTigerBet.find({ roundId: claimed.roundId, status: 'pending' });

  let requestedWinner = null;
  if (claimed.isManual && claimed.manualWinner) {
    requestedWinner = claimed.manualWinner;
  } else if (setting.dragonTigerControlMode === 'manual_override' && setting.dragonTigerManualWinner) {
    requestedWinner = setting.dragonTigerManualWinner;
  } else if (
    ['least_liability', 'house_trap'].includes(setting.dragonTigerControlMode) ||
    (pendingBets.length > 0 && (await shouldHouseWin(setting)))
  ) {
    const payoutMap = { dragon: 0, tiger: 0 };
    for (const b of pendingBets) {
      if (b.betType === 'dragon') payoutMap.dragon += b.betAmount * b.odds;
      if (b.betType === 'tiger') payoutMap.tiger += b.betAmount * b.odds;
    }
    requestedWinner = selectWinningOutcome(['dragon', 'tiger'], payoutMap, {}, true);
  }

  const deal = generateValidDeal(requestedWinner);
  claimed.dragonCard = deal.dragonCard;
  claimed.tigerCard = deal.tigerCard;
  claimed.winner = deal.winner;

  let totalPayout = 0;
  for (const bet of pendingBets) {
    let winMult = 0;
    let isRefund = false;

    if (bet.betType === 'dragon') {
      if (deal.winner === 'dragon') winMult = bet.odds;
      else if (deal.winner === 'tie' || deal.winner === 'suited_tie') {
        winMult = 0.5;
        isRefund = true;
      }
    } else if (bet.betType === 'tiger') {
      if (deal.winner === 'tiger') winMult = bet.odds;
      else if (deal.winner === 'tie' || deal.winner === 'suited_tie') {
        winMult = 0.5;
        isRefund = true;
      }
    } else if (bet.betType === 'tie' && (deal.winner === 'tie' || deal.winner === 'suited_tie')) {
      winMult = bet.odds;
    } else if (bet.betType === 'suited_tie' && deal.winner === 'suited_tie') {
      winMult = bet.odds;
    } else if (bet.betType.startsWith('dragon_')) {
      if (evaluateSideBet(bet.betType.replace('dragon_', ''), deal.dragonCard)) {
        winMult = bet.odds;
      }
    } else if (bet.betType.startsWith('tiger_')) {
      if (evaluateSideBet(bet.betType.replace('tiger_', ''), deal.tigerCard)) {
        winMult = bet.odds;
      }
    }

    if (winMult > 0) {
      const payout = await calculatePayout(bet.betAmount, winMult);
      const lockedBet = await DragonTigerBet.findOneAndUpdate(
        { _id: bet._id, status: 'pending' },
        {
          $set: {
            status: isRefund ? 'refunded' : 'won',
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
          type: isRefund ? 'bet_refund' : 'bet_won',
          amount: payout.playerPayout,
          balanceBefore,
          balanceAfter,
          status: 'completed',
          notes: `Dragon Tiger ${isRefund ? '50% Tie Push' : 'Win'} ₹${payout.playerPayout} on #${claimed.roundId}`,
        });
      }
    } else {
      await DragonTigerBet.updateOne(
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
  const duration = Math.max(15, Number(setting.dragonTigerRoundDuration || 25));
  const now = new Date();

  const epochSec = Math.floor(now.getTime() / 1000);
  const slotEpoch = Math.floor(epochSec / duration) * duration;
  const startTime = new Date(slotEpoch * 1000);
  const endTime = new Date((slotEpoch + duration) * 1000);
  const { ymd, hours, minutes, seconds } = getIstParts(startTime);
  const roundId = `DT${ymd}${String(hours).padStart(2, '0')}${String(minutes).padStart(2, '0')}${String(seconds).padStart(2, '0')}`;

  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= LOCK_COUNTDOWN;

  const expired = await DragonTigerRound.find({
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const r of expired) {
    await settleRound(r);
  }

  let round = await DragonTigerRound.findOne({ roundId });
  if (!round) {
    round = await DragonTigerRound.create({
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

const VALID_BETS = [
  'dragon', 'tiger', 'tie', 'suited_tie',
  'dragon_big', 'dragon_small', 'dragon_red', 'dragon_black', 'dragon_odd', 'dragon_even',
  'tiger_big', 'tiger_small', 'tiger_red', 'tiger_black', 'tiger_odd', 'tiger_even',
];

export const placeBet = async (user, betType, amount) => {
  if (!VALID_BETS.includes(betType)) {
    return { success: false, message: 'Invalid bet type.' };
  }

  const current = await getCurrentRound();
  if (current.is_locked) {
    return { success: false, message: 'Betting is locked for this round.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.dragonTigerMinBet ?? 5);
  const maxBet = Number(setting.dragonTigerMaxBet ?? 25000);
  const stake = round2(amount);

  if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
    return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
  }

  let odds = ODDS_SIDE_BET;
  if (betType === 'dragon' || betType === 'tiger') odds = Number(setting.dragonTigerOddsMain ?? 1.95);
  else if (betType === 'tie') odds = Number(setting.dragonTigerOddsTie ?? 9.0);
  else if (betType === 'suited_tie') odds = Number(setting.dragonTigerOddsSuitedTie ?? 50.0);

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
    notes: `Dragon Tiger bet (${betType}) on Round #${current.round_id}`,
  });

  const bet = await DragonTigerBet.create({
    user: updatedUser._id,
    roundId: current.round_id,
    betType,
    betAmount: stake,
    odds,
  });

  await DragonTigerRound.updateOne(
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
      odds: bet.odds,
      status: bet.status,
    },
    new_balance: balanceAfter,
  };
};
