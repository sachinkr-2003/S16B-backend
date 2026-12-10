import { Router } from 'express';
import { adminLogin, getMe, getSiteConfig, login, logout, register } from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/config', getSiteConfig);
router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);
router.post('/admin/login', adminLogin);
router.post('/admin/logout', protect, logout);
router.get('/me', protect, getMe);

export default router;
