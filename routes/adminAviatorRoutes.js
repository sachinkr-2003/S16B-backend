import { Router } from 'express';
import {
  clearManualCrashMultiplier,
  getDashboardStatus,
  getWinners,
  setManualCrashMultiplier,
  toggleGameStatus,
  updateSettings,
} from '../controllers/aviatorAdminController.js';
import { adminOnly, protect, requirePermission } from '../middleware/authMiddleware.js';
import {
  validateAviatorSettings,
  validateManualCrash,
} from '../validators/aviatorValidator.js';

const router = Router();

router.use(protect, adminOnly);

router.get('/status', requirePermission('game_aviator'), getDashboardStatus);
router.post('/set-manual', requirePermission('game_aviator'), validateManualCrash, setManualCrashMultiplier);
router.post('/clear-manual', requirePermission('game_aviator'), clearManualCrashMultiplier);
router.post('/settings', requirePermission('game_aviator'), validateAviatorSettings, updateSettings);
router.post('/toggle-status', requirePermission('game_aviator'), toggleGameStatus);
router.get('/winners', requirePermission('winners_aviator'), getWinners);

export default router;
