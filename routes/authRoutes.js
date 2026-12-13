import { Router } from 'express';
import {
  adminChangePassword,
  adminLogin,
  changePassword,
  getMe,
  getSiteConfig,
  login,
  logout,
  register,
  setOrChangePaymentPassword,
} from '../controllers/authController.js';
import { adminOnly, protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/config', getSiteConfig);
router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);
router.post('/change-password', protect, changePassword);
router.post('/payment-password', protect, setOrChangePaymentPassword);
router.post('/admin/login', adminLogin);
router.post('/admin/logout', protect, logout);
router.post('/admin/change-password', protect, adminOnly, adminChangePassword);
router.get('/me', protect, getMe);

export default router;
