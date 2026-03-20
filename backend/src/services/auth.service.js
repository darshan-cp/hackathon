const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { User } = require('../models/User');
const { getEnv } = require('../config/env');
const { AppError } = require('../utils/AppError');

function normalizeEmail(email) {
  if (typeof email !== 'string') {
    return '';
  }
  return email.trim().toLowerCase();
}

async function hashPassword(plain, rounds) {
  return bcrypt.hash(plain, rounds);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

function signAccessToken(user, env) {
  if (!env.jwtSecret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.sign(
    {
      sub: String(user._id),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

/**
 * @param {{ email: string; password: string }} input
 */
async function registerUser(input) {
  const env = getEnv();
  const email = normalizeEmail(input.email);
  const password = input.password;

  if (!email || !password) {
    throw new AppError(400, 'Email and password are required', 'VALIDATION');
  }
  if (password.length < 8) {
    throw new AppError(400, 'Password must be at least 8 characters', 'VALIDATION');
  }

  const existing = await User.findOne({ email }).lean().exec();
  if (existing) {
    throw new AppError(409, 'Email already registered', 'EMAIL_TAKEN');
  }

  const passwordHash = await hashPassword(password, env.bcryptRounds);
  const user = await User.create({
    email,
    passwordHash,
    role: 'user',
  });

  const accessToken = signAccessToken(user, env);
  return {
    user: { id: String(user._id), email: user.email, role: user.role },
    accessToken,
  };
}

/**
 * @param {{ email: string; password: string }} input
 */
async function loginUser(input) {
  const env = getEnv();
  const email = normalizeEmail(input.email);
  const password = input.password;

  if (!email || !password) {
    throw new AppError(400, 'Email and password are required', 'VALIDATION');
  }

  const user = await User.findOne({ email }).select('+passwordHash').exec();
  if (!user) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const accessToken = signAccessToken(user, env);
  return {
    user: { id: String(user._id), email: user.email, role: user.role },
    accessToken,
  };
}

module.exports = {
  registerUser,
  loginUser,
  signAccessToken,
  normalizeEmail,
};
