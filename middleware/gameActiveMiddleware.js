import AdminSetting, { GAME_CATALOG } from '../models/AdminSetting.js';
import asyncHandler from '../utils/asyncHandler.js';

export const ensureGameActive = (gameKey) =>
  asyncHandler(async (req, res, next) => {
    const setting = await AdminSetting.getCurrent();
    if (!setting.isGameActive(gameKey)) {
      const gameName = GAME_CATALOG[gameKey]?.name || gameKey;
      return res.status(403).json({
        success: false,
        game_inactive: true,
        message: `${gameName} is currently inactive. Please try again later.`,
      });
    }
    return next();
  });

export const ensureAviatorActive = ensureGameActive('aviator');
