const express = require('express');
const authRoutes = require('./auth.routes');
const healthRoutes = require('./health.routes');
const callRoutes = require('./call.routes');
const dashboardRoutes = require('./dashboard.routes');
const analysisRoutes = require('./analysis.routes');
const { createUploadRouter } = require('./upload.routes');
const { requireAuth } = require('../middlewares/auth.middleware');
const sessionRoutes = require('./session.routes');

/**
 * @param {import('multer').Multer} upload
 */
function createApiRouter(upload) {
  const router = express.Router();

  router.use(authRoutes);
  router.use(healthRoutes);

  const secure = express.Router();
  secure.use(requireAuth);
  secure.use(sessionRoutes);
  secure.use(dashboardRoutes);
  secure.use(analysisRoutes);
  secure.use(createUploadRouter(upload));
  secure.use(callRoutes);

  router.use(secure);
  return router;
}

module.exports = { createApiRouter };
