import AdminSetting from '../models/AdminSetting.js';
import AndarBaharBet from '../models/AndarBaharBet.js';
import AndarBaharRound from '../models/AndarBaharRound.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';
import { calculatePayout } from './gamePayoutService.js';
import { selectWinningOutcome, shouldHouseWin } from './houseProfitService.js';
import { getIstParts, istMidnightUtc, round2 } from '../utils/istTime.js';

export const ROUND_DURATION = 35;
export const LOCK_SECONDS = 10;

const SUITS = ['H', 'D', 'C', 'S'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

const createDeck = () => {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
};

export const simulateGame = (targetSide = null, fixedJoker = null) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let deck = createDeck();
    let joker;
    if (fixedJoker) {
      joker = fixedJoker;
      deck = deck.filter((c) => !(c.suit === fixedJoker.suit && c.rank === fixedJoker.rank));
    } else {
      joker = deck.shift();
    }

    const dealtCards = [];
    let winningSide = null;
    let winningCard = null;
    let side = 'andar';

    for (const card of deck) {
      dealtCards.push({ ...card, side });
      if (card.rank === joker.rank) {
        winningSide = side;
        winningCard = card;
        break;
      }
      side = side === 'andar' ? 'bahar' : 'andar';
    }

    if (!targetSide || winningSide === targetSide) {
      return {
        jokerCard: joker,
        dealtCards,
        winningSide,
        winningCard,
        totalCardsDealt: dealtCards.length,
      };
    }
  }

  return simulateGame(null, fixedJoker);
};

export const getRangeKey = (totalCards) => {
  if (totalCards <= 5) return '1_5';
  if (totalCards <= 10) return '6_10';
  if (totalCards <= 15) return '11_15';
  if (totalCards <= 25) return '16_25';
  return '26_plus';
};

export const getMultipliers = (setting) => ({
  andar: Number(setting.andarMultiplier ?? 1.95),
  bahar: Number(setting.baharMultiplier ?? 1.95),
  min_bet: Number(setting.andarBaharMinBet ?? 10),
  max_bet: Number(setting.andarBaharMaxBet ?? 50000),
  range_1_5: Number(setting.andarBaharRange1_5 ?? 3.5),
  range_6_10: Number(setting.andarBaharRange6_10 ?? 4.0),
  range_11_15: Number(setting.andarBaharRange11_15 ?? 5.0),
  range_16_25: Number(setting.andarBaharRange16_25 ?? 4.5),
  range_26_plus: Number(setting.andarBaharRange26Plus ?? 8.0),
});

export const calculateExposure = async (roundId, setting) => {
  const bets = await AndarBaharBet.find({ roundId, status: 'pending', betType: 'main' });
  const mults = getMultipliers(setting);
  const payoutMap = { andar: 0, bahar: 0 };
  for (const b of bets) {
    if (b.betSelection === 'andar') payoutMap.andar += Number(b.amount) * mults.andar;
    if (b.betSelection === 'bahar') payoutMap.bahar += Number(b.amount) * mults.bahar;
  }
  return payoutMap;
};

export const settleRound = async (round) => {
  const claimed = await AndarBaharRound.findOneAndUpdate(
    { _id: round._id, status: { $in: ['betting', 'dealing'] } },
    { $set: { status: 'settling' } },
    { new: true }
  );
  if (!claimed) return AndarBaharRound.findById(round._id);

  const setting = await AdminSetting.getCurrent();
  const mults = getMultipliers(setting);

  let targetSide = null;
  if (claimed.isManual && claimed.manualWinningSide) {
    targetSide = claimed.manualWinningSide;
  } else if (!claimed.outcomeLocked && claimed.totalBetsCount > 0 && (await shouldHouseWin(setting))) {
    const exposure = await calculateExposure(claimed.roundId, setting);
    targetSide = selectWinningOutcome(['andar', 'bahar'], exposure, {}, true);
  }

  if (targetSide && targetSide !== claimed.winningSide) {
    const sim = simulateGame(targetSide, claimed.jokerCard);
    claimed.dealtCards = sim.dealtCards;
    claimed.winningSide = sim.winningSide;
    claimed.winningCard = sim.winningCard;
    claimed.totalCardsDealt = sim.totalCardsDealt;
  }

  const winningRange = getRangeKey(claimed.totalCardsDealt);
  const pendingBets = await AndarBaharBet.find({ roundId: claimed.roundId, status: 'pending' });
  let totalPayout = 0;

  for (const bet of pendingBets) {
    let winMult = 0;
    if (bet.betType === 'main' && bet.betSelection === claimed.winningSide) {
      winMult = mults[bet.betSelection] || 1.95;
    } else if (bet.betType === 'cards_range' && bet.betSelection === winningRange) {
      winMult = mults[`range_${winningRange}`] || 3.5;
    }

    if (winMult > 0) {
      const payout = await calculatePayout(bet.amount, winMult);
      const lockedBet = await AndarBaharBet.findOneAndUpdate(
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
          notes: `Andar Bahar win ₹${payout.playerPayout} on Round #${claimed.roundId}`,
        });
      }
    } else {
      await AndarBaharBet.updateOne(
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
  const now = new Date();
  const { ymd, dateStr, secondsSinceMidnight } = getIstParts(now);

  const slotIndex = Math.floor(secondsSinceMidnight / ROUND_DURATION) + 1;
  const roundId = `AB${ymd}${String(slotIndex).padStart(5, '0')}`;
  const midnight = istMidnightUtc(dateStr);
  const startTime = new Date(midnight.getTime() + (slotIndex - 1) * ROUND_DURATION * 1000);
  const endTime = new Date(startTime.getTime() + ROUND_DURATION * 1000);
  const remainingSeconds = Math.max(0, Math.ceil((endTime.getTime() - now.getTime()) / 1000));
  const isLocked = remainingSeconds <= LOCK_SECONDS;

  const expired = await AndarBaharRound.find({
    status: { $ne: 'completed' },
    endTime: { $lte: now },
  });
  for (const r of expired) {
    await settleRound(r);
  }

  let round = await AndarBaharRound.findOne({ roundId });
  if (!round) {
    const sim = simulateGame();
    round = await AndarBaharRound.create({
      roundId,
      startTime,
      endTime,
      jokerCard: sim.jokerCard,
      dealtCards: sim.dealtCards,
      winningSide: sim.winningSide,
      winningCard: sim.winningCard,
      totalCardsDealt: sim.totalCardsDealt,
      status: isLocked ? 'dealing' : 'betting',
    });
  } else if (isLocked && round.status === 'betting') {
    // Lock and determine final outcome once before dealing animation plays (avoid re-flip in settleRound)
    const setting = await AdminSetting.getCurrent();
    round.outcomeLocked = true;
    let targetSide = round.isManual && round.manualWinningSide ? round.manualWinningSide : null;
    if (!targetSide && round.totalBetsCount > 0 && (await shouldHouseWin(setting))) {
      const exposure = await calculateExposure(round.roundId, setting);
      targetSide = selectWinningOutcome(['andar', 'bahar'], exposure, {}, true);
    }
    if (targetSide && targetSide !== round.winningSide) {
      const sim = simulateGame(targetSide, round.jokerCard);
      round.dealtCards = sim.dealtCards;
      round.winningSide = sim.winningSide;
      round.winningCard = sim.winningCard;
      round.totalCardsDealt = sim.totalCardsDealt;
    }
    round.status = 'dealing';
    await round.save();
  }

  return {
    roundModel: round,
    round_id: roundId,
    remaining_seconds: remainingSeconds,
    is_locked: isLocked,
    status: round.status,
  };
};

export const placeBet = async (user, betType, betSelection, amount) => {
  const type = String(betType || 'main');
  const sel = String(betSelection || '').trim().toLowerCase();
  const validSelections =
    type === 'main'
      ? ['andar', 'bahar']
      : type === 'cards_range'
      ? ['1_5', '6_10', '11_15', '16_25', '26_plus']
      : [];
  if (!validSelections.includes(sel)) {
    return { success: false, message: 'Invalid Andar Bahar market or selection.' };
  }

  const current = await getCurrentRound();
  if (current.is_locked) {
    return { success: false, message: 'Betting is locked for this round.' };
  }

  const setting = await AdminSetting.getCurrent();
  const minBet = Number(setting.andarBaharMinBet ?? 10);
  const maxBet = Number(setting.andarBaharMaxBet ?? 50000);
  const stake = round2(amount);

  if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
    return { success: false, message: `Bet must be between ₹${minBet} and ₹${maxBet}.` };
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
    notes: `Andar Bahar bet (${betSelection}) on Round #${current.round_id}`,
  });

  const bet = await AndarBaharBet.create({
    user: updatedUser._id,
    roundId: current.round_id,
    betType: betType || 'main',
    betSelection: String(betSelection).toLowerCase(),
    amount: stake,
  });

  await AndarBaharRound.updateOne(
    { roundId: current.round_id },
    { $inc: { totalBetsCount: 1, totalBetAmount: stake } }
  );

  return {
    success: true,
    message: 'Bet placed successfully!',
    new_balance: balanceAfter,
    bet_id: String(bet._id),
    round_id: current.round_id,
    selection: bet.betSelection,
    amount: stake,
  };
};
