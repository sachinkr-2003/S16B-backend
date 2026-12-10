import mongoose from 'mongoose';

const paymentQrSchema = new mongoose.Schema(
  {
    platform: { type: String, default: 'other', trim: true },
    platformName: { type: String, required: true, trim: true },
    upiId: { type: String, default: '' },
    upiName: { type: String, default: '' },
    qrCodePath: { type: String, required: true },
    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const PaymentQr = mongoose.model('PaymentQr', paymentQrSchema);

export default PaymentQr;
