const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const OpenAI = require('openai');
const logger = require('../utils/logger');

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v']);

function isVideoMime(mimeType) {
  if (!mimeType || typeof mimeType !== 'string') {
    return false;
  }
  return mimeType.toLowerCase().startsWith('video/');
}

function looksLikeVideoFile(filePath, mimeType) {
  if (isVideoMime(mimeType)) {
    return true;
  }
  const ext = path.extname(filePath || '').toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

/**
 * @param {string[]} args
 * @returns {Promise<void>}
 */
function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      reject(
        new Error(
          `ffmpeg not available (${err.message}). Install ffmpeg and ensure it is on PATH for video transcription.`
        )
      );
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`ffmpeg failed (exit ${code}): ${stderr.slice(-800)}`));
    });
  });
}

/**
 * Extract mono 16kHz MP3 for speech (Whisper-friendly).
 * @param {string} inputPath
 * @param {string} outputPath
 */
async function extractAudioToMp3(inputPath, outputPath) {
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '64k',
    outputPath,
  ];
  await runFfmpeg(args);
}

/**
 * Transcribe media with OpenAI Whisper. Converts video to audio via ffmpeg when needed.
 *
 * @param {{
 *   inputPath: string;
 *   mimeType?: string;
 *   apiKey: string;
 *   model?: string;
 * }} opts
 * @returns {Promise<string>} transcript text
 */
async function transcribeMedia(opts) {
  const { inputPath, mimeType, apiKey, model = 'whisper-1' } = opts;

  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input file missing: ${inputPath}`);
  }

  const needsVideoExtract = looksLikeVideoFile(inputPath, mimeType);
  const tempFiles = [];

  let pathForWhisper = inputPath;

  try {
    if (needsVideoExtract) {
      const tmpOut = path.join(
        os.tmpdir(),
        `call-audio-${Date.now()}-${Math.random().toString(16).slice(2)}.mp3`
      );
      tempFiles.push(tmpOut);
      logger.info('Extracting audio with ffmpeg', { inputPath, tmpOut });
      await extractAudioToMp3(inputPath, tmpOut);
      pathForWhisper = tmpOut;
    }

    const client = new OpenAI({ apiKey });
    const file = await OpenAI.toFile(
      fs.createReadStream(pathForWhisper),
      path.basename(pathForWhisper)
    );

    logger.debug('Sending audio to Whisper', { model, pathForWhisper });
    const result = await client.audio.transcriptions.create({
      file,
      model,
    });

    const text = (result && result.text) || '';
    return typeof text === 'string' ? text.trim() : '';
  } finally {
    for (const p of tempFiles) {
      try {
        fs.unlinkSync(p);
      } catch (_) {
        /* ignore */
      }
    }
  }
}

/**
 * @param {unknown} err
 */
function isRetryableWhisperError(err) {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const e = /** @type {{ status?: number; statusCode?: number; code?: string }} */ (err);
  const status = e.status ?? e.statusCode;
  if (status === 429) {
    return true;
  }
  if (typeof status === 'number' && status >= 500) {
    return true;
  }
  if (e.code === 'ECONNRESET' || e.code === 'ETIMEDOUT' || e.code === 'EAI_AGAIN') {
    return true;
  }
  if (e.code === 'ECONNABORTED') {
    return true;
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * @param {() => Promise<string>} fn
 * @param {{ maxRetries: number; baseDelayMs: number; label: string }} cfg
 */
async function withRetries(fn, cfg) {
  const { maxRetries, baseDelayMs, label } = cfg;
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const retryable = isRetryableWhisperError(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (!retryable || attempt === maxRetries) {
        logger.error(`${label} failed (final)`, {
          attempt,
          maxRetries,
          message: msg,
        });
        throw err;
      }
      const delay = baseDelayMs * 2 ** attempt;
      logger.warn(`${label} attempt ${attempt + 1} failed, retrying`, {
        message: msg,
        delayMs: delay,
      });
      await sleep(delay);
    }
  }
  throw lastErr;
}

module.exports = {
  transcribeMedia,
  withRetries,
  isVideoMime,
  looksLikeVideoFile,
};
