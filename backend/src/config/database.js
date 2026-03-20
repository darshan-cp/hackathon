const mongoose = require('mongoose');
const logger = require('../utils/logger');

/**
 * @param {string} uri
 */
async function connectDatabase(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  logger.info('MongoDB connected');
}

module.exports = { connectDatabase };
