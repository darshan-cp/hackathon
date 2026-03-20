const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const logger = require('../utils/logger');

/** @type {readonly string[]} */
const DEFAULT_ALLOWED_MIMES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'video/mp4',
  'video/webm',
  'video/quicktime',
];

function parseAllowedMimes() {
  const raw = process.env.ALLOWED_UPLOAD_MIMES;
  if (!raw || !raw.trim()) {
    return DEFAULT_ALLOWED_MIMES;
  }
  return raw.split(',').map((s) => s.trim().toLowerCase());
}

/**
 * @param {{ uploadRoot: string; maxUploadBytes: number }} env
 */
function createUploadMiddleware(env) {
  const allowedMimes = new Set(parseAllowedMimes().map((m) => m.toLowerCase()));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, env.uploadRoot);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '';
      const base = crypto.randomBytes(16).toString('hex');
      cb(null, `${Date.now()}-${base}${ext}`);
    },
  });

  function fileFilter(_req, file, cb) {
    const mime = (file.mimetype || '').toLowerCase();
    if (!allowedMimes.has(mime)) {
      logger.warn('Rejected upload: disallowed mimetype', {
        mimetype: file.mimetype,
        originalname: file.originalname,
      });
      const err = new Error(
        'File type not allowed. Send audio or video (see ALLOWED_UPLOAD_MIMES).'
      );
      err.code = 'INVALID_FILE_TYPE';
      cb(err);
      return;
    }
    cb(null, true);
  }

  return multer({
    storage,
    limits: { fileSize: env.maxUploadBytes },
    fileFilter,
  });
}

module.exports = {
  createUploadMiddleware,
  DEFAULT_ALLOWED_MIMES,
};
