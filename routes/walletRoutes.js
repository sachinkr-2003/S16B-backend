import { Router } from 'express';
import {
  getBalance,
  getDepositInfo,
  getTransactions,
  getWithdrawInfo,
  submitDeposit,
  submitWithdrawal,
} from '../controllers/walletController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadDepositProof, uploadUserQr } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);
router.get('/balance', getBalance);
router.get('/deposit', getDepositInfo);
router.post('/deposit', uploadDepositProof, submitDeposit);
router.get('/withdraw', getWithdrawInfo);
router.post('/withdraw', uploadUserQr, submitWithdrawal);
router.get('/transactions', getTransactions);

export default router;
