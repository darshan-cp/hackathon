const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const fs = require('fs');
const logger = require('./utils/logger');
const { createApiRouter } = require('./routes');
const { createUploadMiddleware } = require('./middlewares/upload.middleware');
const { errorHandler } = require('./middlewares/errorHandler');

/**
 * @param {ReturnType<import('./config/env').getEnv>} env
 */
function createApp(env) {
  fs.mkdirSync(env.uploadRoot, { recursive: true });

  const upload = createUploadMiddleware(env);
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin,
      credentials: true,
    })
  );

  app.use(
    morgan(
      (tokens, req, res) =>
        [
          tokens.method(req, res),
          tokens.url(req, res),
          tokens.status(req, res),
          tokens.res(req, res, 'content-length'),
          '-',
          tokens['response-time'](req, res),
          'ms',
        ].join(' ')
    )
  );

  app.use(express.json({ limit: '2mb' }));
  app.use('/uploads', express.static(env.uploadRoot));

  app.use('/api', createApiRouter(upload));

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
