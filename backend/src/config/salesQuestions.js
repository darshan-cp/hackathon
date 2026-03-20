/**
 * Client-configurable “Common Sales Question Library” for call QA.
 * Override via env SALES_QUESTIONS_JSON (array of { id, text } or { questions: [...] }).
 */

const DEFAULT_SALES_QUESTIONS = [
  {
    id: 'Q1',
    text: 'Are you remodeling the entire kitchen or just replacing cabinets?',
  },
  {
    id: 'Q2',
    text: 'Is this kitchen for your primary home or a rental property?',
  },
  {
    id: 'Q3',
    text: 'What is the approximate size or layout of your kitchen?',
  },
  {
    id: 'Q4',
    text: 'Are you planning to keep the same layout or redesign the kitchen?',
  },
  {
    id: 'Q5',
    text: 'Do you have a preferred cabinet style (Shaker, flat panel, traditional)?',
  },
  {
    id: 'Q6',
    text: 'Do you have a preferred cabinet color or finish?',
  },
  {
    id: 'Q7',
    text: 'What budget range are you targeting for your kitchen cabinets?',
  },
  {
    id: 'Q8',
    text: 'Would you like to schedule a design consultation or review designs?',
  },
  {
    id: 'Q9',
    text: 'What are your thoughts about the design proposal we shared?',
  },
  {
    id: 'Q10',
    text: 'Are you comparing quotes from other companies?',
  },
  {
    id: 'Q11',
    text: 'What materials are the other companies offering?',
  },
  {
    id: 'Q12',
    text: 'Would you like help reviewing the competitor quote?',
  },
  {
    id: 'Q13',
    text: 'Are there any concerns about pricing or materials?',
  },
  {
    id: 'Q14',
    text: 'Are you interested in additional features like soft-close drawers or organizers?',
  },
  {
    id: 'Q15',
    text: 'Do you have any concerns about delivery timelines or installation?',
  },
];

const MAX_QUESTIONS = 40;
const MAX_ID_LEN = 32;
const MAX_TEXT_LEN = 600;

function coerceString(v, maxLen) {
  if (v == null) {
    return '';
  }
  const s = String(v).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/**
 * @param {unknown} raw
 * @returns {{ id: string; text: string }[]}
 */
function normalizeLibraryArray(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const o = /** @type {Record<string, unknown>} */ (item);
    const id = coerceString(o.id ?? o.q ?? o.questionId, MAX_ID_LEN);
    const text = coerceString(o.text ?? o.question ?? o.label, MAX_TEXT_LEN);
    if (!id || !text) {
      continue;
    }
    out.push({ id, text });
    if (out.length >= MAX_QUESTIONS) {
      break;
    }
  }
  return out;
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ id: string; text: string }[]}
 */
function loadSalesQuestionLibrary(env = process.env) {
  const blob = env?.SALES_QUESTIONS_JSON;
  if (typeof blob === 'string' && blob.trim()) {
    try {
      const j = JSON.parse(blob);
      if (Array.isArray(j)) {
        const n = normalizeLibraryArray(j);
        if (n.length > 0) {
          return n;
        }
      }
      if (j && typeof j === 'object' && Array.isArray(j.questions)) {
        const n = normalizeLibraryArray(j.questions);
        if (n.length > 0) {
          return n;
        }
      }
    } catch (_) {
      /* fall back */
    }
  }
  return DEFAULT_SALES_QUESTIONS;
}

/**
 * @param {unknown} stored
 * @param {{ id: string; text: string }[]} library
 * @returns {{ id: string; text: string; covered: boolean; evidence: string }[]}
 */
function mergeSalesCoverageForDisplay(stored, library) {
  const lib = Array.isArray(library) ? library : [];
  const byId = new Map();
  if (Array.isArray(stored)) {
    for (const r of stored) {
      if (r && typeof r === 'object' && r.id != null) {
        byId.set(String(r.id), r);
      }
    }
  }
  return lib.map((q) => {
    const row = byId.get(q.id);
    return {
      id: q.id,
      text: q.text,
      covered: Boolean(row?.covered),
      evidence:
        typeof row?.evidence === 'string' ? row.evidence.trim() : '',
    };
  });
}

/**
 * @param {{ covered?: boolean }[]} rows
 * @returns {number | null}
 */
function questionnaireCoveragePercent(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const n = rows.filter((r) => r.covered).length;
  return Math.round((100 * n) / rows.length);
}

module.exports = {
  DEFAULT_SALES_QUESTIONS,
  loadSalesQuestionLibrary,
  normalizeLibraryArray,
  mergeSalesCoverageForDisplay,
  questionnaireCoveragePercent,
};
