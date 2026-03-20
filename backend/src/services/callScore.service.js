/**
 * Call quality score (0–10) from:
 * - customer sentiment (sentiment_score),
 * - professional communication (communication_quality),
 * - agent behavior (problem_handling + technical_knowledge).
 * Internal sub-scores stay 0–100; final value is scaled to 0–10.
 * Configuration via env (weights and tier → points map).
 */

const DEFAULT_WEIGHTS_RAW = {
  sentiment: 40,
  communication: 35,
  problemHandling: 15,
  technical: 10,
};

const DEFAULT_TIER_POINTS = {
  excellent: 100,
  strong: 92,
  good: 78,
  satisfactory: 65,
  fair: 52,
  mixed: 50,
  weak: 38,
  poor: 25,
  bad: 22,
  unknown: 50,
};

const WEIGHT_KEYS = ['sentiment', 'communication', 'problemHandling', 'technical'];

const TIER_ORDER = [
  'excellent',
  'strong',
  'good',
  'satisfactory',
  'fair',
  'mixed',
  'weak',
  'poor',
  'bad',
  'unknown',
];

function normLabel(label) {
  if (label == null) {
    return '';
  }
  return String(label).trim().toLowerCase();
}

/**
 * Map free-text quality label to a tier key for tierPoints lookup.
 */
function tierFromLabel(label) {
  const s = normLabel(label);
  if (!s) {
    return 'unknown';
  }
  for (const key of TIER_ORDER) {
    if (key !== 'unknown' && s.includes(key)) {
      return key;
    }
  }
  if (s.includes('great') || s.includes('outstanding')) {
    return 'excellent';
  }
  if (s.includes('adequate') || s.includes('average')) {
    return 'fair';
  }
  return 'unknown';
}

/**
 * Normalize weight object to sum 1. Values may be relative integers (e.g. 30) or fractions (e.g. 0.3).
 * @param {Record<string, number>} raw
 */
function normalizeWeights(raw) {
  const nums = WEIGHT_KEYS.map((k) => {
    const v = Number(raw[k]);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  });
  const sum = nums.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    const fallback = WEIGHT_KEYS.map((k) => Number(DEFAULT_WEIGHTS_RAW[k]));
    const s2 = fallback.reduce((a, b) => a + b, 0);
    const out = {};
    WEIGHT_KEYS.forEach((k, i) => {
      out[k] = DEFAULT_WEIGHTS_RAW[k] / s2;
    });
    return out;
  }
  const out = {};
  WEIGHT_KEYS.forEach((k, i) => {
    out[k] = nums[i] / sum;
  });
  return out;
}

function parseWeightsFromEnv(env) {
  const raw = {
    sentiment: parseFloat(
      env.CALL_SCORE_W_SENTIMENT ?? String(DEFAULT_WEIGHTS_RAW.sentiment)
    ),
    communication: parseFloat(
      env.CALL_SCORE_W_COMMUNICATION ?? String(DEFAULT_WEIGHTS_RAW.communication)
    ),
    problemHandling: parseFloat(
      env.CALL_SCORE_W_PROBLEM_HANDLING ?? String(DEFAULT_WEIGHTS_RAW.problemHandling)
    ),
    technical: parseFloat(
      env.CALL_SCORE_W_TECHNICAL ?? String(DEFAULT_WEIGHTS_RAW.technical)
    ),
  };

  if (env.CALL_SCORE_WEIGHTS_JSON) {
    try {
      const j = JSON.parse(env.CALL_SCORE_WEIGHTS_JSON);
      if (j && typeof j === 'object') {
        if (j.sentiment != null) {
          raw.sentiment = Number(j.sentiment);
        }
        if (j.communication != null) {
          raw.communication = Number(j.communication);
        }
        if (j.problemHandling != null) {
          raw.problemHandling = Number(j.problemHandling);
        }
        if (j.technical != null) {
          raw.technical = Number(j.technical);
        }
      }
    } catch (_) {
      /* keep env scalars */
    }
  }

  return normalizeWeights(raw);
}

function parseTierPointsFromEnv(env) {
  const tier = { ...DEFAULT_TIER_POINTS };
  if (env.CALL_SCORE_TIER_POINTS_JSON) {
    try {
      const j = JSON.parse(env.CALL_SCORE_TIER_POINTS_JSON);
      if (j && typeof j === 'object') {
        for (const k of Object.keys(j)) {
          const n = Number(j[k]);
          if (Number.isFinite(n)) {
            tier[k] = Math.max(0, Math.min(100, n));
          }
        }
      }
    } catch (_) {
      /* defaults */
    }
  }
  return tier;
}

/**
 * Optional single JSON blob: { "weights": {...}, "tierPoints": {...} }
 * Overrides fragment env when valid.
 */
function applyCallScoreConfigBlob(env, base) {
  if (!env.CALL_SCORE_CONFIG) {
    return base;
  }
  try {
    const c = JSON.parse(env.CALL_SCORE_CONFIG);
    if (!c || typeof c !== 'object') {
      return base;
    }
    let weights = base.weights;
    let tierPoints = base.tierPoints;
    if (c.weights && typeof c.weights === 'object') {
      weights = normalizeWeights({
        sentiment: c.weights.sentiment ?? DEFAULT_WEIGHTS_RAW.sentiment,
        communication: c.weights.communication ?? DEFAULT_WEIGHTS_RAW.communication,
        problemHandling: c.weights.problemHandling ?? DEFAULT_WEIGHTS_RAW.problemHandling,
        technical: c.weights.technical ?? DEFAULT_WEIGHTS_RAW.technical,
      });
    }
    if (c.tierPoints && typeof c.tierPoints === 'object') {
      tierPoints = { ...DEFAULT_TIER_POINTS, ...base.tierPoints, ...c.tierPoints };
      for (const k of Object.keys(tierPoints)) {
        const n = Number(tierPoints[k]);
        tierPoints[k] = Number.isFinite(n)
          ? Math.max(0, Math.min(100, n))
          : DEFAULT_TIER_POINTS[k] ?? 50;
      }
    }
    return { weights, tierPoints };
  } catch (_) {
    return base;
  }
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
function buildCallScoreConfigFromEnv(env = process.env) {
  const base = {
    weights: parseWeightsFromEnv(env),
    tierPoints: parseTierPointsFromEnv(env),
  };
  return applyCallScoreConfigBlob(env, base);
}

/**
 * Map model sentiment_score to 0–100 sub-score.
 * Supports canonical 0–1 (or -1..1) and legacy 0–100.
 */
function sentimentToSubscore(sentimentScore) {
  const n = Number(sentimentScore);
  if (!Number.isFinite(n)) {
    return 50;
  }
  if (n >= -1 && n <= 1) {
    return ((n + 1) / 2) * 100;
  }
  if (n >= 0 && n <= 100) {
    return Math.max(0, Math.min(100, n));
  }
  return Math.max(0, Math.min(100, 50 + n * 0.05));
}

function qualityToSubscore(label, tierPoints) {
  const tier = tierFromLabel(label);
  const pts = tierPoints[tier];
  if (Number.isFinite(pts)) {
    return Math.max(0, Math.min(100, pts));
  }
  const fallback = tierPoints.unknown;
  return Number.isFinite(fallback) ? Math.max(0, Math.min(100, fallback)) : 50;
}

/**
 * Weighted combination of four dimensions → 0–10 (stored as Analysis.overall_score).
 *
 * @param {{
 *   sentiment_score?: number;
 *   communication_quality?: string;
 *   problem_handling?: string;
 *   technical_knowledge?: string;
 * }} payload
 * @param {{ weights: Record<string, number>; tierPoints: Record<string, number> }} config
 */
function computeCallScore(payload, config) {
  const w = config.weights;
  const t = config.tierPoints;

  const sSent = sentimentToSubscore(payload?.sentiment_score);
  const sComm = qualityToSubscore(payload?.communication_quality, t);
  const sProb = qualityToSubscore(payload?.problem_handling, t);
  const sTech = qualityToSubscore(payload?.technical_knowledge, t);

  const combined =
    w.sentiment * sSent +
    w.communication * sComm +
    w.problemHandling * sProb +
    w.technical * sTech;

  const scaled = Math.max(0, Math.min(100, combined)) / 10;
  return Math.round(scaled * 10) / 10;
}

module.exports = {
  buildCallScoreConfigFromEnv,
  computeCallScore,
  sentimentToSubscore,
  qualityToSubscore,
  tierFromLabel,
  DEFAULT_WEIGHTS_RAW,
  DEFAULT_TIER_POINTS,
};
