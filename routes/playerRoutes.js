import { Router } from 'express';
import * as andarBahar from '../controllers/andarBaharController.js';
import * as cricket from '../controllers/cricketController.js';
import * as dragonTiger from '../controllers/dragonTigerController.js';
import * as home from '../controllers/homeController.js';
import * as horseRacing from '../controllers/horseRacingController.js';
import * as mines from '../controllers/minesController.js';
import * as referral from '../controllers/referralController.js';
import * as roulette from '../controllers/rouletteController.js';
import * as teenPatti from '../controllers/teenPattiController.js';
import * as vortex from '../controllers/vortexController.js';
import * as wingo from '../controllers/wingoController.js';
import { optionalAuth, protect } from '../middleware/authMiddleware.js';
import { ensureGameActive } from '../middleware/gameActiveMiddleware.js';

const router = Router();

// Lobby & Unified Bets
router.get('/lobby', optionalAuth, home.getLobby);
router.get('/my-bets', protect, home.getUnifiedMyBets);
router.get('/referral', protect, referral.getReferralDashboard);

// 2-Digit Lottery
router.get('/live-status', optionalAuth, ensureGameActive('lottery'), home.getLotteryLiveStatus);
router.get('/results/history', ensureGameActive('lottery'), home.getLotteryHistory);
router.post('/bets/place', protect, ensureGameActive('lottery'), home.placeLotteryBet);

// WinGo
router.get('/wingo/status', optionalAuth, ensureGameActive('wingo'), wingo.getLiveStatus);
router.get('/wingo/history', ensureGameActive('wingo'), wingo.getHistory);
router.get('/wingo/my-bets', optionalAuth, ensureGameActive('wingo'), wingo.getMyBets);
router.post('/wingo/place-bet', protect, ensureGameActive('wingo'), wingo.placeBet);

// Andar Bahar
router.get('/andar-bahar/status', optionalAuth, ensureGameActive('andar_bahar'), andarBahar.getLiveStatus);
router.get('/andar-bahar/history', ensureGameActive('andar_bahar'), andarBahar.getHistory);
router.get('/andar-bahar/my-bets', protect, ensureGameActive('andar_bahar'), andarBahar.getMyBets);
router.post('/andar-bahar/place-bet', protect, ensureGameActive('andar_bahar'), andarBahar.placeBet);

// Mines
router.get('/mines/status', optionalAuth, ensureGameActive('mines'), mines.getStatus);
router.get('/mines/ladder', ensureGameActive('mines'), mines.getLadder);
router.get('/mines/history', optionalAuth, ensureGameActive('mines'), mines.getHistory);
router.post('/mines/start', protect, ensureGameActive('mines'), mines.startGame);
router.post('/mines/reveal', protect, ensureGameActive('mines'), mines.revealTile);
router.post('/mines/cashout', protect, ensureGameActive('mines'), mines.cashOut);

// Vortex
router.get('/vortex/status', optionalAuth, ensureGameActive('vortex'), vortex.getStatus);
router.get('/vortex/history', optionalAuth, ensureGameActive('vortex'), vortex.getHistory);
router.post('/vortex/start', protect, ensureGameActive('vortex'), vortex.startGame);
router.post('/vortex/spin', protect, ensureGameActive('vortex'), vortex.spin);
router.post('/vortex/part-cashout', protect, ensureGameActive('vortex'), vortex.partCashout);
router.post('/vortex/cashout', protect, ensureGameActive('vortex'), vortex.cashOut);

// Teen Patti
router.get('/teen-patti/status', optionalAuth, ensureGameActive('teen_patti'), teenPatti.getLiveStatus);
router.get('/teen-patti/history', ensureGameActive('teen_patti'), teenPatti.getHistory);
router.get('/teen-patti/my-bets', protect, ensureGameActive('teen_patti'), teenPatti.getMyBets);
router.post('/teen-patti/place-bet', protect, ensureGameActive('teen_patti'), teenPatti.placeBet);

// Dragon Tiger
router.get('/dragon-tiger/status', optionalAuth, ensureGameActive('dragon_tiger'), dragonTiger.getLiveStatus);
router.get('/dragon-tiger/history', ensureGameActive('dragon_tiger'), dragonTiger.getHistory);
router.get('/dragon-tiger/my-bets', protect, ensureGameActive('dragon_tiger'), dragonTiger.getMyBets);
router.post('/dragon-tiger/place-bet', protect, ensureGameActive('dragon_tiger'), dragonTiger.placeBet);

// Roulette
router.get('/roulette/status', optionalAuth, ensureGameActive('roulette'), roulette.getLiveStatus);
router.get('/roulette/history', ensureGameActive('roulette'), roulette.getHistory);
router.get('/roulette/my-bets', optionalAuth, ensureGameActive('roulette'), roulette.getMyBets);
router.post('/roulette/place-bet', protect, ensureGameActive('roulette'), roulette.placeBet);

// Horse Racing
router.get('/horse-racing/status', optionalAuth, ensureGameActive('horse_racing'), horseRacing.getLiveStatus);
router.get('/horse-racing/history', ensureGameActive('horse_racing'), horseRacing.getHistory);
router.get('/horse-racing/my-bets', optionalAuth, ensureGameActive('horse_racing'), horseRacing.getMyBets);
router.post('/horse-racing/place-bet', protect, ensureGameActive('horse_racing'), horseRacing.placeBet);

// Cricket
router.get('/sports/cricket/matches', optionalAuth, ensureGameActive('cricket'), cricket.getLiveMatches);
router.get('/sports/cricket/match/:id', optionalAuth, ensureGameActive('cricket'), cricket.getMatchDetails);
router.get('/sports/cricket/my-bets', protect, ensureGameActive('cricket'), cricket.getMyBets);
router.post('/sports/cricket/place-bet', protect, ensureGameActive('cricket'), cricket.placeBet);

export default router;
