const { overallScoreToTen } = require('./overallScoreScale');

/**
 * @param {import('mongoose').Document | Record<string, unknown>} doc
 */
function serializeCall(doc) {
  const o = doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;
  if (!o || !o._id) return null;
  const analysis = o.analysis;
  const hasAnalysis = analysis && typeof analysis === 'object';
  return {
    id: String(o._id),
    fileUrl: o.fileUrl,
    originalFilename: o.originalFilename ?? '',
    mimeType: o.mimeType ?? '',
    duration: o.duration ?? null,
    transcript: o.transcript ?? '',
    agentName: o.agentName ?? '',
    customerName: o.customerName ?? '',
    status: o.status,
    createdAt: o.createdAt,
    overall_score: hasAnalysis
      ? overallScoreToTen(analysis.overall_score)
      : null,
    sentiment: hasAnalysis ? (analysis.sentiment ?? '') : '',
    sentiment_score: hasAnalysis
      ? (() => {
          const s = analysis.sentiment_score;
          if (s === undefined || s === null) {
            return null;
          }
          const n = Number(s);
          return Number.isFinite(n) ? n : null;
        })()
      : null,
  };
}

module.exports = { serializeCall };
