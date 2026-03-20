/**
 * Normalize stored overall_score to 0–10 for API responses and aggregations.
 * Legacy analyses used 0–100; values strictly greater than 10 are scaled down.
 * @param {unknown} raw
 * @returns {number | null}
 */
function overallScoreToTen(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return null;
  }
  const x = n > 10 ? n / 10 : n;
  const clamped = Math.min(10, Math.max(0, x));
  return Math.round(clamped * 10) / 10;
}

module.exports = { overallScoreToTen };
