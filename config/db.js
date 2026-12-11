import mongoose from 'mongoose';
import env from './env.js';
import AdminRole from '../models/AdminRole.js';
import AdminSetting from '../models/AdminSetting.js';
import GameSlot from '../models/GameSlot.js';
import Transaction from '../models/Transaction.js';
import User from '../models/User.js';

const ensureTransactionUtrIndex = async () => {
  try {
    const indexes = await Transaction.collection.indexes().catch(() => []);
    const legacy = indexes.find((idx) => idx.name === 'utrNumber_1' && !idx.partialFilterExpression);
    if (legacy) {
      await Transaction.collection.dropIndex('utrNumber_1');
    }
    await Transaction.collection.updateMany(
      { $or: [{ utrNumber: null }, { utrNumber: '' }] },
      { $unset: { utrNumber: '' } }
    );
    await Transaction.syncIndexes();
  } catch (err) {
    console.warn('Transaction utrNumber index check warning:', err.message);
  }
};

const connectDB = async () => {
  const conn = await mongoose.connect(env.mongoUri);
  console.log(`MongoDB connected: ${conn.connection.host}`);

  await ensureTransactionUtrIndex();
  await AdminSetting.getCurrent();
  const superAdminRole = await AdminRole.ensureDefaults();
  await GameSlot.ensureDefaults();
  await seedDefaultUsers(superAdminRole);

  return conn;
};

const seedDefaultUsers = async (superAdminRole) => {
  const devAdminExists = await User.findOne({ email: 'admin@s16b.com' });
  if (!devAdminExists) {
    await User.create({
      name: 'Super Admin',
      username: 'admin',
      phone: '9999999999',
      email: 'admin@s16b.com',
      password: 'password123',
      balance: 100000,
      role: 'admin',
      adminRole: superAdminRole?._id || null,
      status: 'active',
    });
    console.log('Seeded admin: admin@s16b.com / password123');
  }

  // Backfill legacy/seeded admins whose adminRole was null before roles existed
  if (superAdminRole?._id) {
    await User.updateMany(
      { role: 'admin', $or: [{ adminRole: null }, { adminRole: { $exists: false } }] },
      { $set: { adminRole: superAdminRole._id } }
    );
  }
};

export default connectDB;
