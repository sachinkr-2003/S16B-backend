import mongoose from 'mongoose';
import env from './env.js';
import AdminRole from '../models/AdminRole.js';
import AdminSetting from '../models/AdminSetting.js';
import GameSlot from '../models/GameSlot.js';
import User from '../models/User.js';

const connectDB = async () => {
  const conn = await mongoose.connect(env.mongoUri);
  console.log(`MongoDB connected: ${conn.connection.host}`);

  await AdminSetting.getCurrent();
  const superAdminRole = await AdminRole.ensureDefaults();
  await GameSlot.ensureDefaults();
  await seedDefaultUsers(superAdminRole);

  return conn;
};

const seedDefaultUsers = async (superAdminRole) => {
  const laravelAdminExists = await User.findOne({ email: 'red247.online@gmail.com' });
  if (!laravelAdminExists) {
    await User.create({
      name: 'S16B Administrator',
      username: 's16b_admin',
      phone: '9026217223',
      email: 'red247.online@gmail.com',
      password: 'Red247@Admin2026',
      balance: 10000,
      role: 'admin',
      adminRole: superAdminRole?._id || null,
      status: 'active',
    });
    console.log('Seeded primary admin: red247.online@gmail.com / Red247@Admin2026');
  }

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
    console.log('Seeded dev admin: admin@s16b.com / password123');
  }

  const playerExists = await User.findOne({ role: 'user' });
  if (!playerExists) {
    await User.create({
      name: 'Demo Player',
      username: 'player1',
      phone: '9876543210',
      email: 'player@s16b.com',
      password: 'password123',
      balance: 5000,
      role: 'user',
      status: 'active',
    });
    console.log('Seeded default player: 9876543210 / password123');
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
