import { Router } from 'express';
import {
  cancelBet,
  cashOut,
  cashOutAll,
  getHistory,
  getLiveStatus,
  getMyBets,
  placeBet,
  placeDoubleBet,
} from '../controllers/aviatorController.js';
import { optionalAuth, protect } from '../middleware/authMiddleware.js';
import { ensureAviatorActive } from '../middleware/gameActiveMiddleware.js';
import {
  validateCancelBet,
  validateCashOut,
  validatePlaceBet,
  validatePlaceDoubleBet,
} from '../validators/aviatorValidator.js';

const router = Router();

router.get('/status', optionalAuth, getLiveStatus);
router.get('/history', getHistory);
router.get('/my-bets', protect, getMyBets);

router.post('/place-bet', protect, ensureAviatorActive, validatePlaceBet, placeBet);
router.post('/place-double-bet', protect, ensureAviatorActive, validatePlaceDoubleBet, placeDoubleBet);
router.post('/cancel-bet', protect, ensureAviatorActive, validateCancelBet, cancelBet);
router.post('/cashout', protect, ensureAviatorActive, validateCashOut, cashOut);
router.post('/cashout-all', protect, ensureAviatorActive, cashOutAll);

export default router;
