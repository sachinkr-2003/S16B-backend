import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import ApiError from '../utils/ApiError.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.join(__dirname, '..', 'uploads');

const ALLOWED_IMG_EXT = /\.(png|jpe?g|webp|gif|svg|bmp)$/i;

const makeUploader = (subFolder) => {
  const targetDir = path.join(uploadsRoot, subFolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '.png').toLowerCase() || '.png';
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const mimeOk = Boolean(file.mimetype && file.mimetype.startsWith('image/'));
      const extOk = ALLOWED_IMG_EXT.test(file.originalname || '');
      if (!mimeOk && !extOk) {
        return cb(new ApiError(422, 'Only image files (PNG, JPG, WEBP) are allowed.'));
      }
      return cb(null, true);
    },
  });
};

export const uploadDepositProof = makeUploader('proofs').single('screenshot');
export const uploadUserQr = makeUploader(path.join('proofs', 'user_qr')).single('qr_code');
export const uploadAdminProof = makeUploader(path.join('proofs', 'admin_proofs')).single('screenshot');

const qrUploader = makeUploader('qr').fields([
  { name: 'qr_code', maxCount: 1 },
  { name: 'qr', maxCount: 1 },
  { name: 'file', maxCount: 1 },
]);

export const uploadPaymentQr = (req, res, next) => {
  qrUploader(req, res, (err) => {
    if (err) return next(err);
    if (!req.file && req.files) {
      req.file = req.files.qr_code?.[0] || req.files.qr?.[0] || req.files.file?.[0] || null;
    }
    return next();
  });
};
