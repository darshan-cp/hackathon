/**
 * Shared visual bands for quality score (0–10) and sentiment (mapped to the same scale).
 * Thresholds: &lt; 4 → low (red), &gt; 7.5 → high (green), else mid (amber).
 */
export type MetricTone = 'low' | 'mid' | 'high' | 'none';

export function toneFromScoreOutOf10(
  score: number | null | undefined
): MetricTone {
  if (score == null) {
    return 'none';
  }
  const n = Number(score);
  if (!Number.isFinite(n)) {
    return 'none';
  }
  if (n < 4) {
    return 'low';
  }
  if (n > 7.5) {
    return 'high';
  }
  return 'mid';
}

/**
 * Maps API `sentiment_score` to a 0–10-style value for the same bands as quality score.
 * - 0–1 scale (product default): linear ×10
 * - Negative values in [-1, 0): treat as signed −1…0 → (n+1)×5
 * - 0–100 legacy: ÷10
 */
export function sentimentScoreToOutOf10(
  s: number | null | undefined
): number | null {
  if (s == null) {
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) {
    return null;
  }
  if (n >= -1 && n < 0) {
    return (n + 1) * 5;
  }
  if (n >= 0 && n <= 1) {
    return n * 10;
  }
  if (n > 1 && n <= 100) {
    return n / 10;
  }
  return null;
}

export function toneFromSentimentScore(
  s: number | null | undefined
): MetricTone {
  const s10 = sentimentScoreToOutOf10(s);
  if (s10 === null) {
    return 'none';
  }
  return toneFromScoreOutOf10(s10);
}

/** When only a text label exists (e.g. calls list). */
export function toneFromSentimentLabel(
  label: string | null | undefined
): MetricTone {
  const t = (label || '').trim().toLowerCase();
  if (!t) {
    return 'none';
  }
  if (
    /\b(very\s+)?positive\b|\bexcellent\b|\bgreat\b|\bpleased\b|\bsatisfied\b|\bupbeat\b|\bgood\b|\bhappy\b/.test(
      t
    )
  ) {
    return 'high';
  }
  if (
    /\b(very\s+)?negative\b|\bbad\b|\bpoor\b|\bangry\b|\bfrustrated\b|\bupset\b|\bdissatisfied\b|\bhostile\b/.test(
      t
    )
  ) {
    return 'low';
  }
  if (/\bneutral\b|\bmixed\b|\bmoderate\b|\bokay\b|\bok\b|\baverage\b|\bfair\b/.test(t)) {
    return 'mid';
  }
  return 'mid';
}
