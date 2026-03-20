export interface TranscriptSegment {
  time_mmss: string;
  speaker: 'agent' | 'customer' | 'unknown';
  text: string;
}

/** Client-configured sales question + per-call coverage (from API merge). */
export interface SalesQuestionRow {
  id: string;
  text: string;
  covered: boolean;
  evidence: string;
}

export interface Analysis {
  callId: string;
  summary: string;
  sentiment: string;
  sentiment_score: number;
  agent_talk_time: string;
  customer_talk_time: string;
  keywords: string[];
  top_keywords: string[];
  communication_quality: string;
  technical_knowledge: string;
  problem_handling: string;
  business_questions_asked: boolean;
  follow_up_questions: boolean;
  positive_observations: string[];
  negative_observations: string[];
  action_items: string[];
  transcript_segments?: TranscriptSegment[];
  /** Merged with current server question library (id, text, covered, evidence). */
  sales_question_rows?: SalesQuestionRow[];
  /** 0–100 when the library is non-empty. */
  questionnaire_coverage_pct?: number | null;
  overall_score: number;
  createdAt?: string;
  updatedAt?: string;
}
