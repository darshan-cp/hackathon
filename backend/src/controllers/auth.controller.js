const { registerUser, loginUser } = require('../services/auth.service');
const logger = require('../utils/logger');

async function signup(req, res, next) {
  try {
    const result = await registerUser({
      email: req.body?.email,
      password: req.body?.password,
    });
    logger.info('User registered', { email: result.user.email });
    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (e) {
    next(e);
  }
}

async function login(req, res, next) {
  try {
    const result = await loginUser({
      email: req.body?.email,
      password: req.body?.password,
    });
    res.json({
      success: true,
      data: result,
    });
  } catch (e) {
    next(e);
  }
}

module.exports = { signup, login };
