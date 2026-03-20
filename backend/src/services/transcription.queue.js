const path = require('path');
const { getEnv } = require('../config/env');
const logger = require('../utils/logger');
const { updateCallById, findCallLeanById } = require('./call.service');
const { transcribeMedia, withRetries } = require('./transcription.service');
const {
  inferParticipantNamesFromTranscript,
  runAnalysisForCall,
} = require('./aiAnalysis.service');

/** @type {Array<{ callId: string }>} */
const pending = [];
let active = 0;

/**
 * @param {string} callId
 */
async function runTranscriptionJob(callId) {
  const env = getEnv();

  if (!env.openaiApiKey) {
    logger.error('Transcription skipped: OPENAI_API_KEY is not set', { callId });
    await updateCallById(callId, { status: 'failed' });
    return;
  }

  const call = await findCallLeanById(callId);
  if (!call) {
    logger.error('Transcription job: call not found', { callId });
    return;
  }

  const filename = path.basename(call.fileUrl || '');
  const absolutePath = path.join(env.uploadRoot, filename);

  try {
    const transcript = await withRetries(
      () =>
        transcribeMedia({
          inputPath: absolutePath,
          mimeType: call.mimeType,
          apiKey: env.openaiApiKey,
          model: env.whisperModel,
        }),
      {
        maxRetries: env.transcriptionMaxRetries,
        baseDelayMs: env.transcriptionRetryBaseMs,
        label: `Whisper[call=${callId}]`,
      }
    );

    // Keep status as `processing` until GPT analysis finishes — otherwise the UI
    // shows "Completed" while GET /api/analysis/:id still returns 404.
    const patch = {
      transcript,
    };
    const agentTrim = String(call.agentName || '').trim();
    const customerTrim = String(call.customerName || '').trim();
    if (!agentTrim || !customerTrim) {
      const inferred = await inferParticipantNamesFromTranscript(transcript);
      if (!agentTrim && inferred.agentName) {
        patch.agentName = inferred.agentName;
      }
      if (!customerTrim && inferred.customerName) {
        patch.customerName = inferred.customerName;
      }
    }

    await updateCallById(callId, patch);

    logger.info('Transcription completed', {
      callId,
      chars: transcript.length,
    });

    await runAnalysisForCall(callId, transcript);
    await updateCallById(callId, { status: 'completed' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Transcription job failed after retries', {
      callId,
      message,
      stack: err instanceof Error ? err.stack : undefined,
    });
    await updateCallById(callId, { status: 'failed' });
  }
}

function pump() {
  const env = getEnv();
  const max = env.transcriptionConcurrency;

  while (active < max && pending.length > 0) {
    const job = pending.shift();
    if (!job) {
      break;
    }
    active += 1;
    runTranscriptionJob(job.callId)
      .catch((e) => {
        logger.error('Unhandled transcription job error', {
          callId: job.callId,
          message: e instanceof Error ? e.message : String(e),
        });
      })
      .finally(() => {
        active -= 1;
        setImmediate(pump);
      });
  }
}

/**
 * Enqueue async Whisper transcription for a call (non-blocking).
 * @param {string} callId
 */
function enqueueTranscription(callId) {
  if (!callId) {
    return;
  }
  pending.push({ callId: String(callId) });
  logger.info('Transcription queued', {
    callId: String(callId),
    queueDepth: pending.length,
    active,
  });
  setImmediate(pump);
}

module.exports = {
  enqueueTranscription,
};
