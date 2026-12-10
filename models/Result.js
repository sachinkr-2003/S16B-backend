import mongoose from 'mongoose';

export const SLOT_KEYS = ['XA', 'XB', 'XC', 'XD', 'XE', 'XF', 'XG', 'XH', 'XI', 'XJ'];

const resultSchema = new mongoose.Schema(
  {
    resultDate: { type: String, required: true, index: true }, // YYYY-MM-DD (IST)
    slotTime: { type: String, required: true, index: true },
    slotDatetime: { type: Date, default: null, index: true },
    genDatetime: { type: Date, default: null, index: true },
    XA: { type: String, default: null },
    XB: { type: String, default: null },
    XC: { type: String, default: null },
    XD: { type: String, default: null },
    XE: { type: String, default: null },
    XF: { type: String, default: null },
    XG: { type: String, default: null },
    XH: { type: String, default: null },
    XI: { type: String, default: null },
    XJ: { type: String, default: null },
    status: { type: String, enum: ['scheduled', 'published', 'cancelled'], default: 'scheduled' },
    isManual: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

resultSchema.index({ resultDate: 1, slotTime: 1 }, { unique: true });

resultSchema.methods.getNumbersArray = function getNumbersArray() {
  const out = {};
  for (const key of SLOT_KEYS) {
    out[key] = this[key] || '--';
  }
  return out;
};

const Result = mongoose.model('Result', resultSchema);

export default Result;
