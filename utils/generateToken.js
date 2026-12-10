import jwt from 'jsonwebtoken';
import env from '../config/env.js';

const generateToken = (user, expiresInOverride = null) => {
  return jwt.sign(
    { id: user._id.toString(), role: user.role },
    env.jwtSecret,
    { expiresIn: expiresInOverride || env.jwtExpiresIn }
  );
};

export default generateToken;
