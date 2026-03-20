import { Injectable } from '@angular/core';
import {
  HttpClient,
  HttpEvent,
  HttpParams,
  HttpRequest,
} from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import {
  Analysis,
  Call,
  DashboardChartsData,
  DashboardMetrics,
  HealthData,
} from '../models';

interface ApiBody<T> {
  success: boolean;
  data: T;
}

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  private readonly baseUrl = environment.apiUrl;

  constructor(private http: HttpClient) {}

  getHealth(): Observable<HealthData> {
    return this.http
      .get<ApiBody<HealthData>>(`${this.baseUrl}/health`)
      .pipe(map((r) => r.data));
  }

  getDashboardMetrics(): Observable<DashboardMetrics> {
    return this.http
      .get<ApiBody<DashboardMetrics>>(`${this.baseUrl}/dashboard/metrics`)
      .pipe(map((r) => r.data));
  }

  getDashboardCharts(days?: number): Observable<DashboardChartsData> {
    let params = new HttpParams();
    if (days != null && days > 0) {
      params = params.set('days', String(days));
    }
    return this.http
      .get<ApiBody<DashboardChartsData>>(`${this.baseUrl}/dashboard/charts`, {
        params,
      })
      .pipe(map((r) => r.data));
  }

  /**
   * GET /api/calls — server-side pagination and optional search (`q`).
   */
  listCalls(params?: {
    page?: number;
    pageSize?: number;
    q?: string;
  }): Observable<{
    calls: Call[];
    count: number;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    let httpParams = new HttpParams();
    const page = params?.page != null && params.page > 0 ? params.page : 1;
    const pageSize =
      params?.pageSize != null && params.pageSize > 0 ? params.pageSize : 20;
    httpParams = httpParams.set('page', String(page));
    httpParams = httpParams.set('pageSize', String(pageSize));
    const q = params?.q?.trim();
    if (q) {
      httpParams = httpParams.set('q', q);
    }
    return this.http
      .get<
        ApiBody<{
          calls: Call[];
          count: number;
          total: number;
          page: number;
          pageSize: number;
          totalPages: number;
        }>
      >(`${this.baseUrl}/calls`, { params: httpParams })
      .pipe(map((r) => r.data));
  }

  getCall(id: string): Observable<Call> {
    return this.http
      .get<ApiBody<{ call: Call }>>(`${this.baseUrl}/calls/${id}`)
      .pipe(map((r) => r.data.call));
  }

  /** DELETE /api/calls/:id */
  deleteCall(id: string): Observable<void> {
    return this.http
      .delete<ApiBody<{ deleted: boolean }>>(`${this.baseUrl}/calls/${id}`)
      .pipe(map(() => undefined));
  }

  /** GET /api/analysis/:callId */
  getAnalysis(callId: string): Observable<Analysis> {
    return this.http
      .get<ApiBody<{ analysis: Analysis }>>(
        `${this.baseUrl}/analysis/${callId}`
      )
      .pipe(map((r) => r.data.analysis));
  }

  /** POST /api/calls/:id/reanalyze — re-run GPT (e.g. transcript_segments) */
  reanalyzeCall(callId: string): Observable<Analysis> {
    return this.http
      .post<ApiBody<{ analysis: Analysis }>>(
        `${this.baseUrl}/calls/${callId}/reanalyze`,
        {}
      )
      .pipe(map((r) => r.data.analysis));
  }

  uploadCall(
    file: File,
    fields: {
      duration?: number;
      transcript?: string;
      agentName?: string;
      customerName?: string;
    }
  ): Observable<Call> {
    const body = this.buildUploadFormData(file, fields);
    return this.http
      .post<ApiBody<{ call: Call }>>(`${this.baseUrl}/upload`, body)
      .pipe(map((r) => r.data.call));
  }

  /**
   * Same as upload but emits HttpEvent stream for upload progress (UploadProgress) and final response.
   */
  uploadCallWithProgress(
    file: File,
    fields: {
      duration?: number;
      transcript?: string;
      agentName?: string;
      customerName?: string;
    }
  ): Observable<HttpEvent<ApiBody<{ call: Call }>>> {
    const body = this.buildUploadFormData(file, fields);
    const req = new HttpRequest('POST', `${this.baseUrl}/upload`, body, {
      reportProgress: true,
    });
    return this.http.request<ApiBody<{ call: Call }>>(req);
  }

  private buildUploadFormData(
    file: File,
    fields: {
      duration?: number;
      transcript?: string;
      agentName?: string;
      customerName?: string;
    }
  ): FormData {
    const body = new FormData();
    body.append('file', file, file.name);
    if (fields.duration !== undefined && fields.duration !== null) {
      body.append('duration', String(fields.duration));
    }
    if (fields.transcript) {
      body.append('transcript', fields.transcript);
    }
    if (fields.agentName) {
      body.append('agentName', fields.agentName);
    }
    if (fields.customerName) {
      body.append('customerName', fields.customerName);
    }
    return body;
  }
}
