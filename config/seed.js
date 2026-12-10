import mongoose from 'mongoose';
import * as dbModule from './db.js';

const connectDB = dbModule.default || dbModule.connectDB;

const runSeed = async () => {
  try {
    await connectDB();
    console.log('Database seed completed successfully.');
  } catch (err) {
    console.error('Database seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close().catch(() => {});
  }
};

runSeed();
