import http from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import app from './app.js';
import connectDB from './config/db.js';
import env, { corsOptions } from './config/env.js';
import User from './models/User.js';
import { startAviatorLoop } from './services/aviatorEngine.js';

const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: corsOptions,
});

io.on('connection', async (socket) => {
  socket.join('aviator-public');

  const token = socket.handshake.auth?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      const user = await User.findById(decoded.id).select('role status');
      if (user && user.status === 'active' && user.role === 'admin') {
        socket.join('aviator-admin');
      }
    } catch {
      // Ignore invalid socket auth tokens for public stream
    }
  }
});

const startServer = async () => {
  try {
    await connectDB();
    startAviatorLoop(io);
  } catch (error) {
    console.error(`Startup failed: ${error.message}`);
    process.exit(1);
  }

  server.listen(env.port, () => {
    console.log(`S16B Aviator server running in ${env.nodeEnv} mode on port ${env.port}`);
  });
};

startServer();
