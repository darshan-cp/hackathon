export interface KeywordCount {
  keyword: string;
  count: number;
}

export interface DashboardMetrics {
  total_calls: number;
  avg_call_score: number;
  avg_sentiment: number;
  /** Mean duration in seconds when at least one call has duration recorded; otherwise null */
  avg_duration_seconds?: number | null;
  top_keywords: KeywordCount[];
}

export interface DashboardPeriod {
  days: number;
  from: string;
  to: string;
}

export interface SentimentBucket {
  bucket: string;
  label: string;
  min: number | null;
  max: number | null;
  count: number;
}

export interface ScoreTrendPoint {
  date: string;
  avg_score: number;
  call_count: number;
}

export interface DashboardChartsData {
  period: DashboardPeriod;
  sentiment_distribution: SentimentBucket[];
  call_score_trend: ScoreTrendPoint[];
}
