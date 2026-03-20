const OpenAI = require('openai');
const mongoose = require('mongoose');
const { Analysis } = require('../models/Analysis');
const { getEnv } = require('../config/env');
const {
  mergeSalesCoverageForDisplay,
  questionnaireCoveragePercent,
} = require('../config/salesQuestions');
const { computeCallScore } = require('./callScore.service');
const { findCallLeanById } = require('./call.service');
const logger = require('../utils/logger');
const { overallScoreToTen } = require('../utils/overallScoreScale');

/** Exact contract returned by the model and stored in DB (minus callId / overall_score). */
const ANALYSIS_FIELD_KEYS = [
  'summary',
  'sentiment',
  'sentiment_score',
  'agent_talk_time',
  'customer_talk_time',
  'keywords',
  'top_keywords',
  'communication_quality',
  'technical_knowledge',
  'problem_handling',
  'business_questions_asked',
  'follow_up_questions',
  'positive_observations',
  'negative_observations',
  'action_items',
  'transcript_segments',
  'sales_question_coverage',
];

const MAX_TRANSCRIPT_CHARS = 120_000;
const MAX_NAME_INFERENCE_TRANSCRIPT_CHARS = 14_000;
const MAX_PARTICIPANT_NAME_LEN = 120;

function defaultAnalysisPayload() {
  return {
    summary: '',
    sentiment: '',
    sentiment_score: 0,
    agent_talk_time: '',
    customer_talk_time: '',
    keywords: [],
    top_keywords: [],
    communication_quality: '',
    technical_knowledge: '',
    problem_handling: '',
    business_questions_asked: false,
    follow_up_questions: false,
    positive_observations: [],
    negative_observations: [],
    action_items: [],
    transcript_segments: [],
    sales_question_coverage: [],
  };
}

/**
 * Reusable system prompt: strict JSON-only contract.
 */
function buildAnalysisSystemPrompt() {
  const keys = ANALYSIS_FIELD_KEYS.map((k) => `"${k}"`).join(', ');
  return [
    'You are an expert QA analyst for customer–agent phone or support calls.',
    'Analyze ONLY the transcript provided by the user.',
    '',
    'Return a single JSON object with EXACTLY these keys and types (no extra keys, no markdown, no commentary):',
    `{ ${keys} }`,
    '',
    'Type rules:',
    '- summary, sentiment, agent_talk_time, customer_talk_time, communication_quality, technical_knowledge, problem_handling: strings.',
    '- sentiment_score: number (use a 0–1 scale where 0 is very negative, 1 is very positive; use decimals).',
    '- keywords, top_keywords, positive_observations, negative_observations, action_items: arrays of strings.',
    '- business_questions_asked, follow_up_questions: booleans.',
    '- transcript_segments: array of objects. Each object MUST have keys "time_mmss" (string, MM:SS from start of recording), "speaker" (exactly one of: agent, customer, unknown), "text" (string, what that speaker said in that turn).',
    '- sales_question_coverage: array of objects. Each object MUST have keys "id" (string, must match one of the library question ids from the user message), "covered" (boolean — true if the agent asked or the topic was clearly addressed), "evidence" (string — short quote or paraphrase from the transcript, or empty if not covered). Include exactly one object per library id, in the same order as listed.',
    '',
    'Guidelines:',
    '- transcript_segments: split the dialogue into chronological turns. Estimate timestamps: if recording duration (seconds) is given in the user message, distribute times from 00:00 through that duration proportionally by turn length; if not given, use plausible increments (e.g. 5–25s per turn). Use speaker names from the user message when provided to label agent vs customer; otherwise infer from roles (seller/support vs buyer/caller) or use unknown.',
    '- Estimate agent vs customer talk time qualitatively (e.g. "approx 40%" or "majority agent") if diarization is unclear.',
    '- top_keywords: up to 5 most important keywords; keywords: broader list.',
    '- communication_quality, problem_handling, technical_knowledge: assess professional tone/clarity, how well the agent drove the interaction, and product/process knowledge — these inform downstream quality scoring.',
    '- If the transcript is empty or unusable, return empty strings, zeros, false booleans, and empty arrays as appropriate.',
    '- sales_question_coverage: if a client library is provided in the user message, fill it fully; if no library is provided, use an empty array.',
  ].join('\n');
}

/**
 * Normalize clock string to MM:SS (supports H:MM:SS or seconds).
 * @param {unknown} raw
 */
function normalizeTimeMmss(raw) {
  const s = coerceString(raw, 24).trim();
  if (!s) {
    return '00:00';
  }
  const parts = s.split(':').map((p) => parseInt(String(p).trim(), 10));
  if (parts.some((n) => Number.isNaN(n))) {
    return s.length <= 12 ? s : s.slice(0, 12);
  }
  let secTotal = 0;
  if (parts.length === 3) {
    secTotal = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    secTotal = parts[0] * 60 + parts[1];
  } else if (parts.length === 1) {
    secTotal = parts[0];
  } else {
    return '00:00';
  }
  secTotal = Math.max(0, Math.floor(secTotal));
  const mm = Math.floor(secTotal / 60);
  const ss = secTotal % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * @param {unknown} v
 * @param {number} maxItems
 */
function coerceTranscriptSegments(v, maxItems = 200) {
  if (!Array.isArray(v)) {
    return [];
  }
  const out = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const o = /** @type {Record<string, unknown>} */ (item);
    const text = coerceString(o.text, 4000);
    if (!text) {
      continue;
    }
    let speaker = String(o.speaker ?? 'unknown').toLowerCase().trim();
    if (!['agent', 'customer', 'unknown'].includes(speaker)) {
      speaker = 'unknown';
    }
    out.push({
      time_mmss: normalizeTimeMmss(o.time_mmss),
      speaker,
      text,
    });
    if (out.length >= maxItems) {
      break;
    }
  }
  return out;
}

/**
 * Reusable user prompt wrapper around the transcript.
 * @param {string} transcript
 * @param {{ durationSeconds?: number | null; agentName?: string; customerName?: string }} ctx
 */
function buildAnalysisUserPrompt(transcript, ctx = {}) {
  const body =
    typeof transcript === 'string' ? transcript : String(transcript ?? '');
  const clipped = body.length > MAX_TRANSCRIPT_CHARS
    ? `${body.slice(0, MAX_TRANSCRIPT_CHARS)}\n\n[TRUNCATED]`
    : body;
  const parts = [];
  const agent = coerceString(ctx.agentName, 120);
  const customer = coerceString(ctx.customerName, 120);
  if (agent || customer) {
    parts.push('### Speaker names (use for transcript_segments.speaker and display logic)');
    parts.push(`- Agent: ${agent || '(not provided — infer)'}`);
    parts.push(`- Customer: ${customer || '(not provided — infer)'}`);
    parts.push('');
  }
  const dur = ctx.durationSeconds;
  if (dur != null && Number.isFinite(Number(dur)) && Number(dur) > 0) {
    parts.push(
      `### Recording duration: ${Math.round(Number(dur))} seconds — use for realistic transcript_segments timestamps (00:00 through about the end of this window).`
    );
    parts.push('');
  }
  const lib = ctx.salesQuestionLibrary;
  if (Array.isArray(lib) && lib.length > 0) {
    parts.push(
      '### Client sales question library (evaluate coverage — Discovery, Qualification, Sales, Objection handling)'
    );
    parts.push(
      'For each id below, set covered=true if the agent substantially asked about the topic OR the topic was clearly discussed (including if the customer brought it up and the agent engaged). Set evidence to a brief quote or paraphrase, or empty if not covered.'
    );
    for (const q of lib) {
      parts.push(`- ${q.id}: ${q.text}`);
    }
    parts.push('');
  }
  parts.push('### Call transcript', '```', clipped, '```');
  return parts.join('\n');
}

/**
 * Build both prompts for the chat completion.
 * @param {string} transcript
 * @param {{ durationSeconds?: number | null; agentName?: string; customerName?: string }} ctx
 */
function buildAnalysisPrompts(transcript, ctx = {}) {
  return {
    system: buildAnalysisSystemPrompt(),
    user: buildAnalysisUserPrompt(transcript, ctx),
  };
}

/**
 * Strip markdown fences and extract the first JSON object substring if needed.
 * @param {string} raw
 */
function extractJsonText(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  let text = raw.trim();
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)```$/im);
  if (fence) {
    text = fence[1].trim();
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    text = text.slice(start, end + 1);
  }
  return text;
}

function coerceString(v, maxLen = 8000) {
  if (v === null || v === undefined) {
    return '';
  }
  const s = String(v).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function coerceNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function coerceBool(v) {
  if (typeof v === 'boolean') {
    return v;
  }
  if (typeof v === 'string') {
    const l = v.trim().toLowerCase();
    if (l === 'true' || l === 'yes' || l === '1') {
      return true;
    }
    if (l === 'false' || l === 'no' || l === '0') {
      return false;
    }
  }
  return Boolean(v);
}

function coerceStringArray(v, maxItems = 50, maxItemLen = 500) {
  if (Array.isArray(v)) {
    return v
      .map((x) => coerceString(x, maxItemLen))
      .filter((s) => s.length > 0)
      .slice(0, maxItems);
  }
  if (typeof v === 'string' && v.trim()) {
    return v
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return [];
}

const SALES_Q_ID_MAX = 32;

/**
 * @param {unknown} v
 * @param {{ id: string; text: string }[] | undefined} library
 * @param {string[]} warnings
 */
function coerceSalesQuestionCoverage(v, library, warnings) {
  const list = Array.isArray(library) ? library : [];
  if (list.length === 0) {
    return [];
  }
  const byId = new Map();
  if (Array.isArray(v)) {
    for (const item of v) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const o = /** @type {Record<string, unknown>} */ (item);
      const id = coerceString(o.id, SALES_Q_ID_MAX);
      if (!id) {
        continue;
      }
      byId.set(id, {
        id,
        covered: coerceBool(o.covered),
        evidence: coerceString(o.evidence, 500),
      });
    }
  }
  const merged = list.map((q) => {
    const row = byId.get(q.id);
    return {
      id: q.id,
      covered: row ? row.covered : false,
      evidence: row ? row.evidence : '',
    };
  });
  const missingIds = list.filter((q) => !byId.has(q.id)).map((q) => q.id);
  if (missingIds.length > 0) {
    warnings.push(
      `sales_question_coverage missing ids: ${missingIds.slice(0, 8).join(', ')}`
    );
  }
  return merged;
}

/**
 * Merge model output into the strict shape; never throws.
 * @param {unknown} parsed
 * @param {string[]} warnings
 */
function normalizeAnalysisPayload(parsed, warnings, library) {
  const out = defaultAnalysisPayload();
  if (!parsed || typeof parsed !== 'object') {
    warnings.push('Parsed value is not an object; using defaults.');
    return out;
  }
  const o = /** @type {Record<string, unknown>} */ (parsed);
  const lib =
    library !== undefined ? library : getEnv().salesQuestionLibrary;

  out.summary = coerceString(o.summary);
  out.sentiment = coerceString(o.sentiment, 500);
  out.sentiment_score = coerceNumber(o.sentiment_score);
  out.agent_talk_time = coerceString(o.agent_talk_time, 500);
  out.customer_talk_time = coerceString(o.customer_talk_time, 500);
  out.keywords = coerceStringArray(o.keywords, 80, 200);
  out.top_keywords = coerceStringArray(o.top_keywords, 10, 200);
  out.communication_quality = coerceString(o.communication_quality, 200);
  out.technical_knowledge = coerceString(o.technical_knowledge, 200);
  out.problem_handling = coerceString(o.problem_handling, 200);
  out.business_questions_asked = coerceBool(o.business_questions_asked);
  out.follow_up_questions = coerceBool(o.follow_up_questions);
  out.positive_observations = coerceStringArray(o.positive_observations, 40, 1000);
  out.negative_observations = coerceStringArray(o.negative_observations, 40, 1000);
  out.action_items = coerceStringArray(o.action_items, 40, 500);
  out.transcript_segments = coerceTranscriptSegments(o.transcript_segments);
  out.sales_question_coverage = coerceSalesQuestionCoverage(
    o.sales_question_coverage,
    lib,
    warnings
  );

  const extraKeys = Object.keys(o).filter((k) => !ANALYSIS_FIELD_KEYS.includes(k));
  if (extraKeys.length > 0) {
    warnings.push(`Ignored extra keys: ${extraKeys.slice(0, 8).join(', ')}`);
  }

  return out;
}

/**
 * Parse model output safely → normalized payload + warnings.
 * @param {string} rawText
 */
function parseAnalysisResponse(rawText, library) {
  const warnings = [];
  const jsonText = extractJsonText(rawText);
  if (!jsonText) {
    warnings.push('Empty model output after extraction.');
    return { payload: defaultAnalysisPayload(), warnings, parseOk: false };
  }
  try {
    const parsed = JSON.parse(jsonText);
    const payload = normalizeAnalysisPayload(parsed, warnings, library);
    return { payload, warnings, parseOk: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    warnings.push(`JSON.parse failed: ${msg}`);
    return { payload: defaultAnalysisPayload(), warnings, parseOk: false };
  }
}

/**
 * @param {string} callId
 * @param {ReturnType<typeof defaultAnalysisPayload>} payload
 * @param {number} overallScore
 */
async function upsertAnalysisRecord(callId, payload, overallScore) {
  if (!mongoose.Types.ObjectId.isValid(callId)) {
    return null;
  }
  const doc = await Analysis.findOneAndUpdate(
    { callId },
    {
      $set: {
        callId,
        ...payload,
        overall_score: overallScore,
      },
      $unset: { ai_workflow: '' },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).exec();
  return doc;
}

/**
 * @param {OpenAI} client
 * @param {string} model
 * @param {string} system
 * @param {string} user
 */
/**
 * Best-effort agent/customer display names from transcript (empty if unknown).
 * Does not throw; logs warnings on failure.
 * @param {string} transcript
 * @returns {Promise<{ agentName: string; customerName: string }>}
 */
async function inferParticipantNamesFromTranscript(transcript) {
  const empty = { agentName: '', customerName: '' };
  const text = typeof transcript === 'string' ? transcript.trim() : '';
  if (!text) {
    return empty;
  }
  const env = getEnv();
  if (!env.openaiApiKey) {
    return empty;
  }
  try {
    const clip =
      text.length > MAX_NAME_INFERENCE_TRANSCRIPT_CHARS
        ? `${text.slice(0, MAX_NAME_INFERENCE_TRANSCRIPT_CHARS)}\n\n[...]`
        : text;
    const client = new OpenAI({ apiKey: env.openaiApiKey });
    const completion = await client.chat.completions.create({
      model: env.gptAnalysisModel,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: [
            'You read a customer support or sales call transcript.',
            'Return ONE JSON object with keys "agent_name" and "customer_name" (both strings).',
            'agent_name = the company employee or representative if clearly stated (e.g. introductions); otherwise "".',
            'customer_name = the caller, client, person, or company name if clearly stated; otherwise "".',
            'Use short natural labels. Do not invent names not reasonably supported by the transcript.',
            'No extra keys, no markdown.',
          ].join(' '),
        },
        { role: 'user', content: `Transcript:\n${clip}` },
      ],
    });
    const raw = completion.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') {
      return empty;
    }
    const jsonText = extractJsonText(raw);
    if (!jsonText) {
      return empty;
    }
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      return empty;
    }
    const o = /** @type {Record<string, unknown>} */ (parsed);
    const agentName = coerceString(
      o.agent_name ?? o.agentName,
      MAX_PARTICIPANT_NAME_LEN
    );
    const customerName = coerceString(
      o.customer_name ?? o.customerName,
      MAX_PARTICIPANT_NAME_LEN
    );
    return { agentName, customerName };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn('inferParticipantNamesFromTranscript failed', { message });
    return empty;
  }
}

async function requestAnalysisCompletion(client, model, system, user) {
  const completion = await client.chat.completions.create({
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  const choice = completion.choices?.[0];
  const content = choice?.message?.content;
  return typeof content === 'string' ? content : '';
}

/**
 * Run GPT analysis + repair pass if JSON is invalid.
 * @param {string} transcript
 * @param {{ durationSeconds?: number | null; agentName?: string; customerName?: string }} [ctx]
 */
async function runGptAnalysis(transcript, ctx = {}) {
  const env = getEnv();
  if (!env.openaiApiKey) {
    throw new Error('OPENAI_API_KEY is not set');
  }
  const client = new OpenAI({ apiKey: env.openaiApiKey });
  const model = env.gptAnalysisModel;
  const { system, user } = buildAnalysisPrompts(transcript, {
    ...ctx,
    salesQuestionLibrary: env.salesQuestionLibrary,
  });

  let raw = await requestAnalysisCompletion(client, model, system, user);
  let { payload, warnings, parseOk } = parseAnalysisResponse(
    raw,
    env.salesQuestionLibrary
  );

  if (!parseOk) {
    logger.warn('AI analysis: first response invalid, attempting repair pass', {
      warnings,
    });
    const repairUser = [
      'The following text was supposed to be a single JSON object but is invalid or incomplete.',
      'Return ONLY one valid JSON object with the same schema as before. No markdown.',
      '---',
      raw.slice(0, 24_000),
    ].join('\n');
    raw = await requestAnalysisCompletion(client, model, system, repairUser);
    const second = parseAnalysisResponse(raw, env.salesQuestionLibrary);
    payload = second.payload;
    warnings = warnings.concat(second.warnings);
    parseOk = second.parseOk;
    if (!parseOk) {
      logger.error('AI analysis: repair pass failed; persisting default-shaped payload', {
        warnings,
      });
    }
  } else if (warnings.length > 0) {
    logger.warn('AI analysis: normalized with warnings', { warnings });
  }

  const overallScore = computeCallScore(payload, env.callScoreConfig);
  return { payload, overallScore, warnings, parseOk };
}

/**
 * After transcription: analyze and persist. Does not throw (logs only).
 * @param {string} callId
 * @param {string} transcript
 */
async function runAnalysisForCall(callId, transcript) {
  const text = typeof transcript === 'string' ? transcript.trim() : '';
  if (!text) {
    logger.info('AI analysis skipped: empty transcript', { callId });
    return;
  }
  const env = getEnv();
  if (!env.openaiApiKey) {
    logger.warn('AI analysis skipped: OPENAI_API_KEY missing', { callId });
    return;
  }
  try {
    const call = await findCallLeanById(callId);
    const ctx = {
      durationSeconds: call?.duration ?? null,
      agentName: call?.agentName ?? '',
      customerName: call?.customerName ?? '',
    };
    const { payload, overallScore, warnings, parseOk } = await runGptAnalysis(
      text,
      ctx
    );
    const scoreToStore = parseOk ? overallScore : 0;
    await upsertAnalysisRecord(callId, payload, scoreToStore);
    if (!parseOk) {
      logger.error('AI analysis stored with defaults (JSON parse failed after repair)', {
        callId,
        warnings,
      });
    } else {
      logger.info('AI analysis stored', {
        callId,
        overallScore: scoreToStore,
        warningCount: warnings.length,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('AI analysis failed', { callId, message });
  }
}

/**
 * @param {string} callId
 */
async function getAnalysisForCall(callId) {
  if (!mongoose.Types.ObjectId.isValid(callId)) {
    return null;
  }
  return Analysis.findOne({ callId }).lean().exec();
}

function serializeAnalysis(doc) {
  if (!doc) {
    return null;
  }
  const o = doc;
  const env = getEnv();
  const salesRows = mergeSalesCoverageForDisplay(
    o.sales_question_coverage,
    env.salesQuestionLibrary
  );
  const qPct = questionnaireCoveragePercent(salesRows);
  return {
    callId: String(o.callId),
    summary: o.summary ?? '',
    sentiment: o.sentiment ?? '',
    sentiment_score: o.sentiment_score ?? 0,
    agent_talk_time: o.agent_talk_time ?? '',
    customer_talk_time: o.customer_talk_time ?? '',
    keywords: o.keywords ?? [],
    top_keywords: o.top_keywords ?? [],
    communication_quality: o.communication_quality ?? '',
    technical_knowledge: o.technical_knowledge ?? '',
    problem_handling: o.problem_handling ?? '',
    business_questions_asked: Boolean(o.business_questions_asked),
    follow_up_questions: Boolean(o.follow_up_questions),
    positive_observations: o.positive_observations ?? [],
    negative_observations: o.negative_observations ?? [],
    action_items: o.action_items ?? [],
    transcript_segments: Array.isArray(o.transcript_segments)
      ? o.transcript_segments.map((s) => {
          const sp = String(s.speaker ?? 'unknown').toLowerCase();
          const speaker = ['agent', 'customer', 'unknown'].includes(sp)
            ? sp
            : 'unknown';
          return {
            time_mmss: s.time_mmss ?? '',
            speaker,
            text: s.text ?? '',
          };
        })
      : [],
    sales_question_rows: salesRows,
    questionnaire_coverage_pct: qPct,
    overall_score: overallScoreToTen(o.overall_score) ?? 0,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

module.exports = {
  ANALYSIS_FIELD_KEYS,
  buildAnalysisSystemPrompt,
  buildAnalysisUserPrompt,
  buildAnalysisPrompts,
  extractJsonText,
  parseAnalysisResponse,
  normalizeAnalysisPayload,
  inferParticipantNamesFromTranscript,
  runGptAnalysis,
  runAnalysisForCall,
  getAnalysisForCall,
  serializeAnalysis,
  upsertAnalysisRecord,
  defaultAnalysisPayload,
  coerceSalesQuestionCoverage,
};
