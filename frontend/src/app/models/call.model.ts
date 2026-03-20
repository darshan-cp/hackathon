export type CallStatus = 'uploaded' | 'processing' | 'completed' | 'failed';

export interface Call {
  id: string;
  fileUrl: string;
  /** Original upload filename (friendly label when names are missing). */
  originalFilename?: string;
  mimeType?: string;
  duration: number | null;
  transcript: string;
  agentName?: string;
  customerName?: string;
  status: CallStatus;
  createdAt: string;
  /** 0–10 quality score from analysis when present */
  overall_score?: number | null;
  sentiment?: string;
  /** 0–1 (or legacy) sentiment index when analysis exists */
  sentiment_score?: number | null;
}
