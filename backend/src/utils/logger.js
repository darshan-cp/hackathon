function ts() {
  return new Date().toISOString();
}

const level = (process.env.LOG_LEVEL || 'info').toLowerCase();

const levels = { error: 0, warn: 1, info: 2, debug: 3 };
const current = levels[level] ?? levels.info;

function log(prefix, args) {
  // eslint-disable-next-line no-console
  console.log(`[${ts()}] ${prefix}`, ...args);
}

module.exports = {
  error: (...args) => {
    if (current >= levels.error) log('[ERROR]', args);
  },
  warn: (...args) => {
    if (current >= levels.warn) log('[WARN]', args);
  },
  info: (...args) => {
    if (current >= levels.info) log('[INFO]', args);
  },
  debug: (...args) => {
    if (current >= levels.debug) log('[DEBUG]', args);
  },
};
