const { getEnv } = require('./config/env');
const { connectDatabase } = require('./config/database');
const { createApp } = require('./app');
const logger = require('./utils/logger');

async function main() {
  const env = getEnv();

  if (env.nodeEnv === 'production' && !process.env.JWT_SECRET) {
    logger.error('JWT_SECRET is required in production');
    process.exit(1);
  }
  if (!env.jwtSecret) {
    logger.warn('Using default JWT_SECRET — set JWT_SECRET for any non-local use');
  }

  try {
    await connectDatabase(env.mongoUri);
  } catch (e) {
    logger.error('MongoDB connection failed:', e.message);
    process.exit(1);
  }

  const app = createApp(env);
  app.listen(env.port, () => {
    logger.info(`API listening on http://localhost:${env.port}`);
    logger.info(`Uploads directory: ${env.uploadRoot}`);
    if (!env.openaiApiKey) {
      logger.warn('OPENAI_API_KEY is not set — uploads will move to status "failed" after queue runs');
    } else {
      logger.info('Whisper transcription enabled', {
        model: env.whisperModel,
        concurrency: env.transcriptionConcurrency,
        maxRetries: env.transcriptionMaxRetries,
      });
      logger.info('GPT call analysis model', { model: env.gptAnalysisModel });
      logger.info('Call score weights (normalized)', env.callScoreConfig.weights);
    }
  });
}

main();
