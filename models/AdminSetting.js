import mongoose from 'mongoose';

export const GAME_CATALOG = {
  lottery: { name: '2-Digit Lottery', permission: 'game_lottery' },
  wingo: { name: 'WinGo Color Game', permission: 'game_wingo' },
  andar_bahar: { name: 'Andar Bahar Live', permission: 'game_andar_bahar' },
  aviator: { name: 'Aviator Live Crash', permission: 'game_aviator' },
  mines: { name: 'Mines 5x5', permission: 'game_mines' },
  vortex: { name: 'Vortex Wheel', permission: 'game_vortex' },
  teen_patti: { name: '20-20 Teen Patti', permission: 'game_teen_patti' },
  dragon_tiger: { name: 'Dragon Tiger Live', permission: 'game_dragon_tiger' },
  roulette: { name: 'European Roulette', permission: 'game_roulette' },
  horse_racing: { name: 'Horse Racing Derby', permission: 'game_horse_racing' },
  cricket: { name: 'Cricket Live Exchange', permission: 'game_cricket' },
};

const adminSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    siteName: { type: String, default: 'S16B' },
    upiId: { type: String, default: 's16b@upi' },
    upiName: { type: String, default: 'Official S16B Payments' },
    businessName: { type: String, default: 'S16B Gaming' },
    bankAccountNumber: { type: String, default: '' },
    bankIfsc: { type: String, default: '' },
    bankName: { type: String, default: '' },
    qrCodePath: { type: String, default: '' },
    instructions: { type: String, default: 'Scan QR or pay via UPI, then upload payment screenshot and UTR number.' },
    minDeposit: { type: Number, default: 100 },
    maxDeposit: { type: Number, default: 50000 },
    minWithdrawal: { type: Number, default: 200 },
    supportWhatsapp: { type: String, default: '9026217223' },
    supportEmail: { type: String, default: 'support@s16b.com' },

    // Global engine & commissions
    winMultiplier: { type: Number, default: 90 },
    winCommissionPercent: { type: Number, default: 10 },
    referralCommissionPercent: { type: Number, default: 1 },
    bettingLockMinutes: { type: Number, default: 2 },
    autoResultMode: { type: Boolean, default: true },
    houseProfitRate: { type: Number, default: 78 },
    gameStatuses: { type: Map, of: Boolean, default: {} },

    // Lottery
    lotteryMinBet: { type: Number, default: 10 },
    lotteryMaxBet: { type: Number, default: 10000 },

    // WinGo
    wingoMinBet: { type: Number, default: 1 },
    wingoMaxBet: { type: Number, default: 50000 },

    // Andar Bahar
    andarMultiplier: { type: Number, default: 1.95 },
    baharMultiplier: { type: Number, default: 1.95 },
    andarBaharMinBet: { type: Number, default: 10 },
    andarBaharMaxBet: { type: Number, default: 50000 },
    andarBaharRange1_5: { type: Number, default: 3.5 },
    andarBaharRange6_10: { type: Number, default: 4.0 },
    andarBaharRange11_15: { type: Number, default: 5.0 },
    andarBaharRange16_25: { type: Number, default: 4.5 },
    andarBaharRange26Plus: { type: Number, default: 8.0 },

    // Aviator
    aviatorMinBet: { type: Number, default: 10 },
    aviatorMaxBet: { type: Number, default: 50000 },
    aviatorManualMultiplier: { type: Number, default: null },

    // Mines
    minesMinBet: { type: Number, default: 1 },
    minesMaxBet: { type: Number, default: 25000 },
    minesHouseEdge: { type: Number, default: 3 },
    minesJackpotMinBet: { type: Number, default: 10 },
    minesJackpotPool: { type: Number, default: 1417.61 },
    minesControlMode: { type: String, enum: ['fair', 'house_trap', 'step_limit'], default: 'house_trap' },
    minesRiggedRate: { type: Number, default: 78 },
    minesForceBlastStep: { type: Number, default: 0 },
    minesMaxWinMultiplier: { type: Number, default: 0 },

    // Vortex
    vortexMinBet: { type: Number, default: 1 },
    vortexMaxBet: { type: Number, default: 25000 },
    vortexHouseEdge: { type: Number, default: 3.5 },
    vortexControlMode: { type: String, enum: ['fair', 'house_trap'], default: 'house_trap' },
    vortexRiggedRate: { type: Number, default: 78 },
    vortexMaxMultiplierCap: { type: Number, default: 0 },

    // Teen Patti
    teenPattiMinBet: { type: Number, default: 5 },
    teenPattiMaxBet: { type: Number, default: 25000 },
    teenPattiOddsPlayer: { type: Number, default: 1.95 },
    teenPattiOddsTie: { type: Number, default: 9.0 },
    teenPattiRoundDuration: { type: Number, default: 25 },
    teenPattiControlMode: { type: String, enum: ['fair', 'house_trap', 'manual_override'], default: 'fair' },
    teenPattiManualWinner: { type: String, default: null },

    // Dragon Tiger
    dragonTigerMinBet: { type: Number, default: 5 },
    dragonTigerMaxBet: { type: Number, default: 25000 },
    dragonTigerOddsMain: { type: Number, default: 1.95 },
    dragonTigerOddsTie: { type: Number, default: 9.0 },
    dragonTigerOddsSuitedTie: { type: Number, default: 50.0 },
    dragonTigerRoundDuration: { type: Number, default: 25 },
    dragonTigerControlMode: { type: String, enum: ['fair', 'least_liability', 'house_trap', 'manual_override'], default: 'fair' },
    dragonTigerManualWinner: { type: String, default: null },

    // Roulette
    rouletteMinBet: { type: Number, default: 10 },
    rouletteMaxBet: { type: Number, default: 25000 },
    rouletteRoundDuration: { type: Number, default: 30 },
    rouletteControlMode: { type: String, enum: ['fair', 'admin_profit', 'manual'], default: 'fair' },
    rouletteManualNumber: { type: Number, default: null },
    rouletteRedMultiplier: { type: Number, default: 5.0 },
    rouletteBlackMultiplier: { type: Number, default: 7.0 },
    rouletteRedWeight: { type: Number, default: 70.0 },
    rouletteBlackWeight: { type: Number, default: 29.0 },
    rouletteGreenWeight: { type: Number, default: 1.0 },

    // Horse Racing
    horseRacingMinBet: { type: Number, default: 10 },
    horseRacingMaxBet: { type: Number, default: 25000 },
    horseRacingRoundDuration: { type: Number, default: 60 },
    horseRacingControlMode: { type: String, enum: ['fair', 'admin_profit', 'manual'], default: 'fair' },
    horseRacingManualWinner: { type: Number, default: null },
  },
  { timestamps: true }
);

adminSettingSchema.methods.isGameActive = function isGameActive(gameKey) {
  if (!this.gameStatuses) return true;
  const val = this.gameStatuses instanceof Map ? this.gameStatuses.get(gameKey) : this.gameStatuses[gameKey];
  return val === undefined ? true : Boolean(val);
};

adminSettingSchema.methods.getGameStatusesObject = function getGameStatusesObject() {
  const out = {};
  for (const key of Object.keys(GAME_CATALOG)) {
    out[key] = this.isGameActive(key);
  }
  return out;
};

adminSettingSchema.methods.getFormattedWhatsapp = function getFormattedWhatsapp() {
  let digits = String(this.supportWhatsapp || '9026217223').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits || '919026217223';
};

adminSettingSchema.statics.getCurrent = async function getCurrent() {
  let setting = await this.findOne({ key: 'default' });
  if (!setting) {
    setting = await this.create({ key: 'default' });
  }
  return setting;
};

const AdminSetting = mongoose.model('AdminSetting', adminSettingSchema);

export default AdminSetting;
