const { Call } = require('../models/Call');
const { Analysis } = require('../models/Analysis');

const TOP_KEYWORD_LIMIT = 20;
const DEFAULT_CHART_DAYS = 90;
const MAX_CHART_DAYS = 365;

/**
 * @param {unknown} daysParam
 */
function parseChartDays(daysParam) {
  if (daysParam === undefined || daysParam === null || daysParam === '') {
    return DEFAULT_CHART_DAYS;
  }
  const n = parseInt(String(daysParam), 10);
  if (Number.isNaN(n) || n < 1) {
    return DEFAULT_CHART_DAYS;
  }
  return Math.min(MAX_CHART_DAYS, n);
}

function round2(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) {
    return 0;
  }
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Parallel aggregations: Call count + single Analysis $facet (averages + keywords).
 */
async function getDashboardMetrics() {
  const [totalCalls, durationAgg, facetRow] = await Promise.all([
    Call.countDocuments().exec(),
    Call.aggregate([
      { $match: { duration: { $ne: null, $gte: 0 } } },
      {
        $group: {
          _id: null,
          avg_duration: { $avg: '$duration' },
        },
      },
    ]).exec(),
    Analysis.aggregate([
      {
        $facet: {
          averages: [
            {
              $addFields: {
                _overall10: {
                  $let: {
                    vars: { s: { $ifNull: ['$overall_score', 0] } },
                    in: {
                      $cond: {
                        if: { $gt: ['$$s', 10] },
                        then: { $divide: ['$$s', 10] },
                        else: '$$s',
                      },
                    },
                  },
                },
              },
            },
            {
              $group: {
                _id: null,
                analyzed: { $sum: 1 },
                avg_call_score: { $avg: '$_overall10' },
                avg_sentiment: { $avg: '$sentiment_score' },
              },
            },
          ],
          top_keywords: [
            {
              $project: {
                _kw: {
                  $filter: {
                    input: {
                      $concatArrays: [
                        { $ifNull: ['$keywords', []] },
                        { $ifNull: ['$top_keywords', []] },
                      ],
                    },
                    as: 'k',
                    cond: {
                      $gt: [
                        {
                          $strLenCP: {
                            $trim: { input: { $toString: '$$k' } },
                          },
                        },
                        0,
                      ],
                    },
                  },
                },
              },
            },
            { $unwind: { path: '$_kw', preserveNullAndEmptyArrays: false } },
            {
              $group: {
                _id: { $toLower: { $trim: { input: '$_kw' } } },
                count: { $sum: 1 },
              },
            },
            { $match: { _id: { $nin: [null, ''] } } },
            { $sort: { count: -1, _id: 1 } },
            { $limit: TOP_KEYWORD_LIMIT },
            {
              $project: {
                _id: 0,
                keyword: '$_id',
                count: 1,
              },
            },
          ],
        },
      },
    ]).exec(),
  ]);

  const facet = facetRow[0] || { averages: [], top_keywords: [] };
  const avgDoc = facet.averages[0] || {};
  const durDoc = durationAgg[0];

  return {
    total_calls: totalCalls,
    avg_call_score: round2(avgDoc.avg_call_score ?? 0),
    avg_sentiment: round2(avgDoc.avg_sentiment ?? 0),
    avg_duration_seconds:
      durDoc && durDoc.avg_duration != null && !Number.isNaN(Number(durDoc.avg_duration))
        ? round2(durDoc.avg_duration)
        : null,
    top_keywords: facet.top_keywords || [],
  };
}

/**
 * Charts within a rolling window on Analysis.createdAt (indexed).
 * @param {{ days: number }} opts
 */
async function getDashboardCharts(opts) {
  const days = opts.days;
  const now = new Date();
  const from = new Date(now);
  from.setUTCDate(from.getUTCDate() - days);
  from.setUTCHours(0, 0, 0, 0);

  const matchWindow = { createdAt: { $gte: from, $lte: now } };

  const rows = await Analysis.aggregate([
    { $match: matchWindow },
    {
      $facet: {
        sentiment_distribution: [
          {
            $addFields: {
              sc: {
                $min: [
                  1,
                  {
                    $max: [{ $ifNull: ['$sentiment_score', 0] }, 0],
                  },
                ],
              },
            },
          },
          {
            $addFields: {
              bucket: {
                $switch: {
                  branches: [
                    { case: { $lt: ['$sc', 0.2] }, then: 'very_negative' },
                    { case: { $lt: ['$sc', 0.4] }, then: 'negative' },
                    { case: { $lt: ['$sc', 0.6] }, then: 'neutral' },
                    { case: { $lt: ['$sc', 0.8] }, then: 'positive' },
                  ],
                  default: 'very_positive',
                },
              },
            },
          },
          {
            $group: {
              _id: '$bucket',
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ],
        call_score_trend: [
          {
            $addFields: {
              _overall10: {
                $let: {
                  vars: { s: { $ifNull: ['$overall_score', 0] } },
                  in: {
                    $cond: {
                      if: { $gt: ['$$s', 10] },
                      then: { $divide: ['$$s', 10] },
                      else: '$$s',
                    },
                  },
                },
              },
            },
          },
          {
            $group: {
              _id: {
                $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' },
              },
              avg_score: { $avg: '$_overall10' },
              call_count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
          {
            $project: {
              _id: 0,
              date: '$_id',
              avg_score: {
                $round: [{ $ifNull: ['$avg_score', 0] }, 2],
              },
              call_count: 1,
            },
          },
        ],
      },
    },
  ]).exec();

  const out = rows[0] || { sentiment_distribution: [], call_score_trend: [] };

  const bucketMeta = {
    very_negative: { label: 'Very negative', min: 0, max: 0.2 },
    negative: { label: 'Negative', min: 0.2, max: 0.4 },
    neutral: { label: 'Neutral', min: 0.4, max: 0.6 },
    positive: { label: 'Positive', min: 0.6, max: 0.8 },
    very_positive: { label: 'Very positive', min: 0.8, max: 1 },
  };

  const sentiment_distribution = (out.sentiment_distribution || []).map((d) => {
    const key = d._id;
    const meta = bucketMeta[key] || { label: String(key), min: null, max: null };
    return {
      bucket: key,
      label: meta.label,
      min: meta.min,
      max: meta.max,
      count: d.count,
    };
  });

  /** Ensure all buckets appear (0 count) for stable frontend charts */
  const order = ['very_negative', 'negative', 'neutral', 'positive', 'very_positive'];
  const byBucket = Object.fromEntries(sentiment_distribution.map((x) => [x.bucket, x]));
  const sentiment_distribution_full = order.map((bucket) => {
    if (byBucket[bucket]) {
      return byBucket[bucket];
    }
    const meta = bucketMeta[bucket];
    return {
      bucket,
      label: meta.label,
      min: meta.min,
      max: meta.max,
      count: 0,
    };
  });

  return {
    period: {
      days,
      from: from.toISOString(),
      to: now.toISOString(),
    },
    sentiment_distribution: sentiment_distribution_full,
    call_score_trend: out.call_score_trend || [],
  };
}

module.exports = {
  getDashboardMetrics,
  getDashboardCharts,
  parseChartDays,
  DEFAULT_CHART_DAYS,
};
