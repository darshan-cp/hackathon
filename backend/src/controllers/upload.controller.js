const path = require('path');
const { createCall } = require('../services/call.service');
const { enqueueTranscription } = require('../services/transcription.queue');
const { serializeCall } = require('../utils/callSerializer');
const { AppError } = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * POST /api/upload — multipart field name: `file`
 * Optional text fields: duration (number), transcript (string)
 */
async function uploadCall(req, res, next) {
  try {
    if (!req.file) {
      throw new AppError(400, 'No file provided. Use form field "file".', 'NO_FILE');
    }

    const fileUrl = `/uploads/${req.file.filename}`;
    const originalFilename = path
      .basename(String(req.file.originalname || '').replace(/\\/g, '/'))
      .slice(0, 255);
    let duration = null;
    if (req.body.duration !== undefined && req.body.duration !== '') {
      const n = Number(req.body.duration);
      if (Number.isNaN(n) || n < 0) {
        throw new AppError(400, 'duration must be a non-negative number', 'INVALID_DURATION');
      }
      duration = n;
    }

    const transcript =
      typeof req.body.transcript === 'string' ? req.body.transcript.trim() : '';

    const agentName =
      typeof req.body.agentName === 'string' ? req.body.agentName.trim() : '';
    const customerName =
      typeof req.body.customerName === 'string'
        ? req.body.customerName.trim()
        : '';

    const doc = await createCall({
      fileUrl,
      originalFilename,
      mimeType: req.file.mimetype || '',
      duration,
      transcript,
      agentName,
      customerName,
      status: 'processing',
    });

    enqueueTranscription(String(doc._id));

    logger.info('Call record created from upload; transcription queued', {
      id: String(doc._id),
      fileUrl,
      mimeType: req.file.mimetype,
      bytes: req.file.size,
    });

    res.status(201).json({
      success: true,
      data: {
        call: serializeCall(doc),
      },
    });
  } catch (e) {
    next(e);
  }
}

module.exports = { uploadCall };
