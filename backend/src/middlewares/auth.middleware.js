const jwt = require('jsonwebtoken');
const { getEnv } = require('../config/env');

/**
 * @typedef {{ id: string; email: string; role: string }} AuthUser
 */

/**
 * Verify Bearer JWT and set req.user.
 */
function requireAuth(req, res, next) {
  const env = getEnv();
  if (!env.jwtSecret) {
    return res.status(503).json({
      success: false,
      error: { code: 'AUTH_MISCONFIGURED', message: 'Server authentication is not configured' },
    });
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
  }

  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
  }

  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const sub = payload.sub;
    if (!sub) {
      throw new Error('Invalid token payload');
    }
    /** @type {AuthUser} */
    req.user = {
      id: String(sub),
      email: typeof payload.email === 'string' ? payload.email : '',
      role: typeof payload.role === 'string' ? payload.role : 'user',
    };
    next();
  } catch {
    return res.status(401).json({
      success: false,
      error: { code: 'TOKEN_INVALID', message: 'Invalid or expired token' },
    });
  }
}

/**
 * @param {...string} roles
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
      });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
