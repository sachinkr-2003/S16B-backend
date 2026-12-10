import mongoose from 'mongoose';

const gameSlotSchema = new mongoose.Schema(
  {
    slotTime: { type: String, required: true, unique: true, trim: true },
    displayOrder: { type: Number, default: 0 },
    intervalMinutes: { type: Number, default: 20 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

gameSlotSchema.statics.ensureDefaults = async function ensureDefaults() {
  const count = await this.countDocuments();
  if (count >= 41) return;

  // Match Laravel DatabaseSeeder: 09:00 AM - 11:00 AM (15m) + 11:20 AM - 09:40 PM (20m) = 41 slots
  const defaultSlots = [
    { slotTime: '09:00 AM', intervalMinutes: 15 },
    { slotTime: '09:15 AM', intervalMinutes: 15 },
    { slotTime: '09:30 AM', intervalMinutes: 15 },
    { slotTime: '09:45 AM', intervalMinutes: 15 },
    { slotTime: '10:00 AM', intervalMinutes: 15 },
    { slotTime: '10:15 AM', intervalMinutes: 15 },
    { slotTime: '10:30 AM', intervalMinutes: 15 },
    { slotTime: '10:45 AM', intervalMinutes: 15 },
    { slotTime: '11:00 AM', intervalMinutes: 15 },
    { slotTime: '11:20 AM', intervalMinutes: 20 },
    { slotTime: '11:40 AM', intervalMinutes: 20 },
    { slotTime: '12:00 PM', intervalMinutes: 20 },
    { slotTime: '12:20 PM', intervalMinutes: 20 },
    { slotTime: '12:40 PM', intervalMinutes: 20 },
    { slotTime: '01:00 PM', intervalMinutes: 20 },
    { slotTime: '01:20 PM', intervalMinutes: 20 },
    { slotTime: '01:40 PM', intervalMinutes: 20 },
    { slotTime: '02:00 PM', intervalMinutes: 20 },
    { slotTime: '02:20 PM', intervalMinutes: 20 },
    { slotTime: '02:40 PM', intervalMinutes: 20 },
    { slotTime: '03:00 PM', intervalMinutes: 20 },
    { slotTime: '03:20 PM', intervalMinutes: 20 },
    { slotTime: '03:40 PM', intervalMinutes: 20 },
    { slotTime: '04:00 PM', intervalMinutes: 20 },
    { slotTime: '04:20 PM', intervalMinutes: 20 },
    { slotTime: '04:40 PM', intervalMinutes: 20 },
    { slotTime: '05:00 PM', intervalMinutes: 20 },
    { slotTime: '05:20 PM', intervalMinutes: 20 },
    { slotTime: '05:40 PM', intervalMinutes: 20 },
    { slotTime: '06:00 PM', intervalMinutes: 20 },
    { slotTime: '06:20 PM', intervalMinutes: 20 },
    { slotTime: '06:40 PM', intervalMinutes: 20 },
    { slotTime: '07:00 PM', intervalMinutes: 20 },
    { slotTime: '07:20 PM', intervalMinutes: 20 },
    { slotTime: '07:40 PM', intervalMinutes: 20 },
    { slotTime: '08:00 PM', intervalMinutes: 20 },
    { slotTime: '08:20 PM', intervalMinutes: 20 },
    { slotTime: '08:40 PM', intervalMinutes: 20 },
    { slotTime: '09:00 PM', intervalMinutes: 20 },
    { slotTime: '09:20 PM', intervalMinutes: 20 },
    { slotTime: '09:40 PM', intervalMinutes: 20 },
  ];

  // Clear legacy 13-slot hourly set only if old seed left non-41 entries without 09:15 AM
  const has15MinSlot = await this.exists({ slotTime: '09:15 AM' });
  if (count > 0 && !has15MinSlot) {
    await this.deleteMany({});
  }

  for (let idx = 0; idx < defaultSlots.length; idx += 1) {
    const slot = defaultSlots[idx];
    await this.updateOne(
      { slotTime: slot.slotTime },
      {
        $set: {
          displayOrder: idx + 1,
          intervalMinutes: slot.intervalMinutes,
        },
        $setOnInsert: {
          isActive: true,
        },
      },
      { upsert: true }
    );
  }
};

const GameSlot = mongoose.model('GameSlot', gameSlotSchema);

export default GameSlot;
