const express = require('express');
const { uploadCall } = require('../controllers/upload.controller');

/**
 * @param {import('multer').Multer} upload
 */
function createUploadRouter(upload) {
  const router = express.Router();
  router.post('/upload', upload.single('file'), uploadCall);
  return router;
}

module.exports = { createUploadRouter };
