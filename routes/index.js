import { Router } from 'express';
import adminAviatorRoutes from './adminAviatorRoutes.js';
import adminRoutes from './adminRoutes.js';
import authRoutes from './authRoutes.js';
import aviatorRoutes from './aviatorRoutes.js';
import playerRoutes from './playerRoutes.js';
import walletRoutes from './walletRoutes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/wallet', walletRoutes);
router.use('/aviator', aviatorRoutes);
router.use('/admin/aviator', adminAviatorRoutes);
router.use('/admin', adminRoutes);
router.use('/', playerRoutes);

export default router;
