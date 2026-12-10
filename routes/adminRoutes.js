import { Router } from 'express';
import * as dash from '../controllers/admin/adminDashboardController.js';
import * as fin from '../controllers/admin/adminFinanceController.js';
import * as games from '../controllers/admin/adminGamesController.js';
import * as users from '../controllers/admin/adminUsersController.js';
import { adminOnly, protect, requirePermission } from '../middleware/authMiddleware.js';
import { uploadPaymentQr } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect, adminOnly);

// Dashboard & Game Status
router.get('/dashboard', dash.getDashboard);
router.get('/sidebar-counts', dash.getSidebarCounts);
router.post('/games/:game/toggle-status', dash.toggleGameStatus);

// Support
router.get('/support', requirePermission('support_settings'), dash.getSupportSettings);
router.post('/support', requirePermission('support_settings'), dash.updateSupportSettings);

// Bets Monitor
router.get('/bets', requirePermission('bets_view'), dash.getAllBets);

// Users & Ledger
router.get('/users', requirePermission('users_view'), users.getUsers);
router.post('/users', requirePermission('users_manage'), users.createUser);
router.post('/users/:id/balance', requirePermission('users_manage'), users.adjustUserBalance);
router.post('/users/:id/toggle-status', requirePermission('users_manage'), users.toggleUserStatus);

router.get('/ledger', requirePermission('users_view'), users.getLedgerIndex);
router.get('/ledger/:id', requirePermission('users_view'), users.getLedgerDetail);
router.get('/ledger/:id/export', requirePermission('users_view'), users.exportLedgerCsv);
router.post('/ledger/:id/balance', requirePermission('users_manage'), users.adjustUserBalance);

// Roles & Staff
router.get('/roles', requirePermission('roles_management'), users.getRolesAndStaff);
router.post('/roles', requirePermission('roles_management'), users.storeRole);
router.put('/roles/:id', requirePermission('roles_management'), users.updateRole);
router.delete('/roles/:id', requirePermission('roles_management'), users.destroyRole);
router.post('/staff', requirePermission('roles_management'), users.storeStaff);
router.put('/staff/:id', requirePermission('roles_management'), users.updateStaff);
router.post('/staff/:id/toggle-status', requirePermission('roles_management'), users.toggleStaffStatus);
router.post('/staff/:id/toggle', requirePermission('roles_management'), users.toggleStaffStatus);
router.delete('/staff/:id', requirePermission('roles_management'), users.destroyStaff);

// Payments & QRs
router.get('/payments/settings', requirePermission('payment_settings'), fin.getPaymentSettings);
router.get('/settings', requirePermission('payment_settings'), fin.getPaymentSettings);
router.post('/payments/settings', requirePermission('payment_settings'), uploadPaymentQr, fin.updatePaymentSettings);
router.post('/payments/qrs', requirePermission('payment_settings'), uploadPaymentQr, fin.storeQr);
router.post('/payments/qrs/:id/toggle', requirePermission('payment_settings'), fin.toggleQr);
router.delete('/payments/qrs/:id', requirePermission('payment_settings'), fin.deleteQr);
router.get('/payments/daily', requirePermission('daily_transactions'), fin.getDailyTransactions);

router.get('/payments/deposits', requirePermission('deposits_view'), fin.getDeposits);
router.post('/payments/deposits/:id/approve', requirePermission('deposits_manage'), fin.approveDeposit);
router.post('/payments/deposits/:id/reject', requirePermission('deposits_manage'), fin.rejectDeposit);

router.get('/payments/withdrawals', requirePermission('withdrawals_view'), fin.getWithdrawals);
router.post('/payments/withdrawals/:id/approve', requirePermission('withdrawals_manage'), fin.approveWithdrawal);
router.post('/payments/withdrawals/:id/reject', requirePermission('withdrawals_manage'), fin.rejectWithdrawal);

// Game Controls & Winners
router.get('/results', requirePermission('game_lottery'), games.getLotteryAdmin);
router.post('/results/manual', requirePermission('game_lottery'), games.saveLotteryManualResult);
router.post('/results/instant-generate', requirePermission('game_lottery'), games.instantGenerateLottery);
router.get('/winners', requirePermission('winners_lottery'), games.getLotteryWinners);

router.get('/wingo', requirePermission('game_wingo'), games.getWingoAdmin);
router.post('/wingo/manual-target', requirePermission('game_wingo'), games.setWingoManualTarget);
router.post('/wingo/manual-number', requirePermission('game_wingo'), games.setWingoManualTarget);
router.post('/wingo/clear-manual', requirePermission('game_wingo'), games.clearWingoManual);
router.get('/wingo/winners', requirePermission('winners_wingo'), games.getWingoWinners);

router.get('/andar-bahar', requirePermission('game_andar_bahar'), games.getAndarBaharAdmin);
router.post('/andar-bahar/manual-winner', requirePermission('game_andar_bahar'), games.setAndarBaharManual);
router.post('/andar-bahar/clear-manual', requirePermission('game_andar_bahar'), games.clearAndarBaharManual);
router.post('/andar-bahar/settings', requirePermission('game_andar_bahar'), games.updateAndarBaharSettings);
router.get('/andar-bahar/winners', requirePermission('winners_andar_bahar'), games.getAndarBaharWinners);

router.get('/mines', requirePermission('game_mines'), games.getMinesAdmin);
router.post('/mines/settings', requirePermission('game_mines'), games.updateMinesSettings);
router.post('/mines/force-bust/:id', requirePermission('game_mines'), games.forceBustMines);
router.post('/mines/force-cashout/:id', requirePermission('game_mines'), games.forceCashoutMines);
router.get('/mines/winners', requirePermission('winners_mines'), games.getMinesWinners);

router.get('/vortex', requirePermission('game_vortex'), games.getVortexAdmin);
router.post('/vortex/settings', requirePermission('game_vortex'), games.updateVortexSettings);
router.post('/vortex/force-bust/:id', requirePermission('game_vortex'), games.forceBustVortex);
router.post('/vortex/force-cashout/:id', requirePermission('game_vortex'), games.forceCashoutVortex);
router.get('/vortex/winners', requirePermission('winners_vortex'), games.getVortexWinners);

router.get('/teen-patti', requirePermission('game_teen_patti'), games.getTeenPattiAdmin);
router.post('/teen-patti/set-winner', requirePermission('game_teen_patti'), games.setTeenPattiManual);
router.post('/teen-patti/mode', requirePermission('game_teen_patti'), games.setTeenPattiMode);
router.post('/teen-patti/clear-manual', requirePermission('game_teen_patti'), games.clearTeenPattiManual);
router.post('/teen-patti/settings', requirePermission('game_teen_patti'), games.updateTeenPattiSettings);
router.get('/teen-patti/winners', requirePermission('winners_teen_patti'), games.getTeenPattiWinners);

router.get('/dragon-tiger', requirePermission('game_dragon_tiger'), games.getDragonTigerAdmin);
router.post('/dragon-tiger/set-winner', requirePermission('game_dragon_tiger'), games.setDragonTigerManual);
router.post('/dragon-tiger/mode', requirePermission('game_dragon_tiger'), games.setDragonTigerMode);
router.post('/dragon-tiger/clear-manual', requirePermission('game_dragon_tiger'), games.clearDragonTigerManual);
router.post('/dragon-tiger/settings', requirePermission('game_dragon_tiger'), games.updateDragonTigerSettings);
router.get('/dragon-tiger/winners', requirePermission('winners_dragon_tiger'), games.getDragonTigerWinners);

router.get('/roulette', requirePermission('game_roulette'), games.getRouletteAdmin);
router.post('/roulette/set-number', requirePermission('game_roulette'), games.setRouletteManualNumber);
router.post('/roulette/clear-manual', requirePermission('game_roulette'), games.clearRouletteManual);
router.post('/roulette/settings', requirePermission('game_roulette'), games.updateRouletteSettings);

router.get('/horse-racing', requirePermission('game_horse_racing'), games.getHorseRacingAdmin);
router.post('/horse-racing/set-winner', requirePermission('game_horse_racing'), games.setHorseRacingManual);
router.post('/horse-racing/clear-manual', requirePermission('game_horse_racing'), games.clearHorseRacingManual);
router.post('/horse-racing/settings', requirePermission('game_horse_racing'), games.updateHorseRacingSettings);
router.get('/horse-racing/winners', requirePermission('winners_horse_racing'), games.getHorseRacingWinners);

router.get('/sports/cricket', requirePermission('game_cricket'), games.getCricketAdmin);
router.post('/sports/cricket/test-api', requirePermission('game_cricket'), games.adminTestCricketApi);
router.post('/sports/cricket/sync', requirePermission('game_cricket'), games.adminSyncCricketApi);
router.post('/sports/cricket/settle', requirePermission('game_cricket'), games.adminSettleCricketMarket);

export default router;
