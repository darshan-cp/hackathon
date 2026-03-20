/** Align with backend Call model + JSON envelope */

export type CallStatus = 'uploaded' | 'processing' | 'completed' | 'failed';

export interface Call {
  id: string;
  fileUrl: string;
  mimeType?: string;
  duration: number | null;
  transcript: string;
  status: CallStatus;
  createdAt: string;
}

export interface HealthPayload {
  status: string;
  timestamp: string;
  service: string;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiErrorBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
}
