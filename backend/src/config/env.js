const path = require('path');
const { buildCallScoreConfigFromEnv } = require('../services/callScore.service');
const { loadSalesQuestionLibrary } = require('./salesQuestions');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

function getEnv() {
  const port = parseInt(process.env.PORT || '5000', 10);
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hackathon';
  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:4200';
  const maxUploadMb = parseFloat(process.env.MAX_UPLOAD_MB || '50', 10);
  const uploadDir = process.env.UPLOAD_DIR || 'uploads';
  const uploadRoot = path.resolve(__dirname, '../../', uploadDir);
  const openaiApiKey = process.env.OPENAI_API_KEY || '';
  const whisperModel = process.env.WHISPER_MODEL || 'whisper-1';
  const gptAnalysisModel = process.env.GPT_ANALYSIS_MODEL || 'gpt-4o-mini';
  const transcriptionMaxRetries = parseInt(process.env.TRANSCRIPTION_MAX_RETRIES || '3', 10);
  const transcriptionRetryBaseMs = parseInt(
    process.env.TRANSCRIPTION_RETRY_BASE_MS || '2000',
    10
  );
  const transcriptionConcurrency = parseInt(
    process.env.TRANSCRIPTION_CONCURRENCY || '2',
    10
  );

  const jwtSecret =
    process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-only-change-me');
  const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '7d';
  const bcryptRounds = parseInt(process.env.BCRYPT_ROUNDS || '10', 10);

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: Number.isNaN(port) ? 5000 : port,
    mongoUri,
    corsOrigin: corsOrigin === '*' ? true : corsOrigin,
    maxUploadBytes: Math.max(1, Number.isNaN(maxUploadMb) ? 50 : maxUploadMb) * 1024 * 1024,
    uploadDir,
    uploadRoot,
    openaiApiKey,
    whisperModel,
    gptAnalysisModel,
    transcriptionMaxRetries: Number.isNaN(transcriptionMaxRetries) ? 3 : Math.max(0, transcriptionMaxRetries),
    transcriptionRetryBaseMs: Number.isNaN(transcriptionRetryBaseMs)
      ? 2000
      : Math.max(200, transcriptionRetryBaseMs),
    transcriptionConcurrency: Number.isNaN(transcriptionConcurrency)
      ? 2
      : Math.max(1, Math.min(8, transcriptionConcurrency)),
    callScoreConfig: buildCallScoreConfigFromEnv(process.env),
    salesQuestionLibrary: loadSalesQuestionLibrary(process.env),
    jwtSecret,
    jwtExpiresIn,
    bcryptRounds: Number.isNaN(bcryptRounds) ? 10 : Math.min(15, Math.max(8, bcryptRounds)),
  };
}

module.exports = { getEnv };
