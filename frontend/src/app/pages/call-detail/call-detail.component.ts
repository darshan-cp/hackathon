import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiService } from '../../services/api.service';
import { Analysis, Call, SalesQuestionRow } from '../../models';
import type { MetricTone } from '../../utils/metric-tone';
import {
  toneFromScoreOutOf10,
  toneFromSentimentLabel,
  toneFromSentimentScore,
} from '../../utils/metric-tone';

@Component({
  selector: 'app-call-detail',
  templateUrl: './call-detail.component.html',
  styleUrls: ['./call-detail.component.scss'],
})
export class CallDetailComponent implements OnInit, OnDestroy {
  @ViewChild('recAudio') recAudioRef?: ElementRef<HTMLAudioElement>;

  id: string | null = null;
  call: Call | null = null;
  analysis: Analysis | null = null;
  /** Page-level: AI insights vs transcript vs recording */
  mainTab: 'insights' | 'transcript' | 'recording' = 'insights';

  /** Inline recording tab player */
  recordingPlaying = false;
  audioCurrent = 0;
  audioDuration = 0;

  errorCall: string | null = null;
  errorAnalysis: string | null = null;
  loadingCall = false;
  loadingAnalysis = false;

  /** Poll while GPT analysis is still persisting after transcription. */
  private analysisPollTimer: ReturnType<typeof setTimeout> | null = null;
  private analysisPollAttempts = 0;
  private static readonly ANALYSIS_POLL_MS = 2500;
  private static readonly ANALYSIS_POLL_MAX = 48;

  constructor(private route: ActivatedRoute, private api: ApiService) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      this.id = params.get('id');
      if (this.id) {
        this.loadCall(this.id);
        this.loadAnalysis(this.id, false);
      }
    });
  }

  ngOnDestroy(): void {
    this.clearAnalysisPoll();
  }

  loadCall(callId: string): void {
    this.loadingCall = true;
    this.errorCall = null;
    this.call = null;
    this.api.getCall(callId).subscribe({
      next: (c) => {
        this.call = c;
        this.loadingCall = false;
      },
      error: (err) => {
        this.errorCall =
          err.status === 404
            ? 'Call not found.'
            : err?.error?.error?.message ||
              err?.message ||
              'Failed to load call.';
        this.loadingCall = false;
      },
    });
  }

  loadAnalysis(callId: string, rerunGpt: boolean): void {
    this.clearAnalysisPoll();
    this.loadingAnalysis = true;
    this.errorAnalysis = null;
    if (!rerunGpt) {
      this.analysis = null;
    }
    const req = rerunGpt
      ? this.api.reanalyzeCall(callId)
      : this.api.getAnalysis(callId);
    req.subscribe({
      next: (a) => {
        this.analysis = a;
        this.loadingAnalysis = false;
        this.errorAnalysis = null;
      },
      error: (err: unknown) => {
        if (this.isAnalysisNotReadyError(err) && !rerunGpt) {
          this.errorAnalysis = null;
          this.loadingAnalysis = true;
          this.scheduleAnalysisPoll(callId);
          return;
        }
        this.setAnalysisHttpError(err, rerunGpt);
        this.loadingAnalysis = false;
      },
    });
  }

  private isAnalysisNotReadyError(err: unknown): boolean {
    const e = err as HttpErrorResponse & {
      error?: { error?: { code?: string } };
    };
    const code = e?.error?.error?.code;
    if (code === 'ANALYSIS_NOT_FOUND') {
      return true;
    }
    return e?.status === 404;
  }

  private setAnalysisHttpError(err: unknown, rerunGpt: boolean): void {
    const e = err as HttpErrorResponse & {
      error?: { error?: { message?: string } };
      message?: string;
    };
    if (e?.status === 404 && !rerunGpt) {
      this.errorAnalysis =
        'Analysis not ready yet — transcription or GPT may still be running.';
      return;
    }
    const msg =
      e?.error?.error?.message ||
      (typeof e?.message === 'string' ? e.message : '') ||
      '';
    this.errorAnalysis = msg.trim() || 'Failed to load analysis.';
  }

  private clearAnalysisPoll(): void {
    if (this.analysisPollTimer != null) {
      clearTimeout(this.analysisPollTimer);
      this.analysisPollTimer = null;
    }
    this.analysisPollAttempts = 0;
  }

  private scheduleAnalysisPoll(callId: string): void {
    this.clearAnalysisPoll();
    const run = (): void => {
      this.api.getAnalysis(callId).subscribe({
        next: (a) => {
          this.analysis = a;
          this.loadingAnalysis = false;
          this.errorAnalysis = null;
          this.clearAnalysisPoll();
        },
        error: (err: unknown) => {
          this.analysisPollAttempts += 1;
          if (
            !this.isAnalysisNotReadyError(err) ||
            this.analysisPollAttempts >=
              CallDetailComponent.ANALYSIS_POLL_MAX
          ) {
            this.setAnalysisHttpError(err, false);
            this.loadingAnalysis = false;
            this.clearAnalysisPoll();
            return;
          }
          this.analysisPollTimer = setTimeout(
            run,
            CallDetailComponent.ANALYSIS_POLL_MS
          );
        },
      });
    };
    run();
  }

  get overallScoreBadge(): string | null {
    if (this.analysis == null) {
      return null;
    }
    return `${this.analysis.overall_score}/10`;
  }

  get questionnaireCoverageBadge(): string | null {
    const a = this.analysis;
    const rows = a?.sales_question_rows;
    if (!rows?.length) {
      return null;
    }
    const covered = rows.filter((r) => r.covered).length;
    const pct = a?.questionnaire_coverage_pct;
    if (pct != null && Number.isFinite(Number(pct))) {
      return `${Math.round(Number(pct))}% · ${covered}/${rows.length}`;
    }
    return `${covered}/${rows.length}`;
  }

  questionnaireCoverageBadgeTone(): 'low' | 'mid' | 'high' | null {
    const pct = this.analysis?.questionnaire_coverage_pct;
    if (pct == null || !Number.isFinite(Number(pct))) {
      return null;
    }
    const t = toneFromScoreOutOf10(Number(pct) / 10);
    return t === 'none' ? null : t;
  }

  get sentimentScoreBadge(): string | null {
    if (this.analysis == null) {
      return null;
    }
    const n = Number(this.analysis.sentiment_score);
    if (Number.isNaN(n)) {
      return null;
    }
    return n.toFixed(2);
  }

  get sentimentBarPercent(): number {
    const s = this.analysis?.sentiment_score;
    if (s == null || Number.isNaN(Number(s))) {
      return 0;
    }
    const n = Number(s);
    if (n >= -1 && n <= 1) {
      return Math.round(Math.max(0, Math.min(1, n)) * 100);
    }
    return Math.round(Math.max(0, Math.min(100, n)));
  }

  sentimentTone(): 'positive' | 'negative' | 'neutral' {
    const s = this.analysis?.sentiment_score;
    if (s == null) {
      return 'neutral';
    }
    const n = Number(s);
    const norm = n >= -1 && n <= 1 ? n : n / 100;
    if (norm >= 0.55) {
      return 'positive';
    }
    if (norm < 0.45) {
      return 'negative';
    }
    return 'neutral';
  }

  /** 0–10 hero + badges */
  heroQualityTone(): 'low' | 'mid' | 'high' {
    const t = toneFromScoreOutOf10(this.analysis?.overall_score);
    return t === 'none' ? 'mid' : t;
  }

  overallBadgeTone(): 'low' | 'mid' | 'high' | null {
    if (this.analysis == null) {
      return null;
    }
    const t = toneFromScoreOutOf10(this.analysis.overall_score);
    return t === 'none' ? null : t;
  }

  sentimentBadgeTone(): 'low' | 'mid' | 'high' | null {
    if (this.analysis == null) {
      return null;
    }
    const t = toneFromSentimentScore(this.analysis.sentiment_score);
    return t === 'none' ? null : t;
  }

  /** Sentiment label + meter: prefer numeric score, else text. */
  sentimentSectionTone(): MetricTone {
    const t = toneFromSentimentScore(this.analysis?.sentiment_score);
    if (t !== 'none') {
      return t;
    }
    return toneFromSentimentLabel(this.analysis?.sentiment);
  }

  hasItems(arr: string[] | null | undefined): boolean {
    return !!arr?.some((x) => x?.trim());
  }

  hasSalesQuestionRows(rows: SalesQuestionRow[] | null | undefined): boolean {
    return !!rows?.length;
  }

  callTitle(c: Call): string {
    const agent = (c.agentName || '').trim();
    const cust = (c.customerName || '').trim();
    if (agent && cust) {
      return `${agent} & ${cust}`;
    }
    if (agent) {
      return agent;
    }
    if (cust) {
      return cust;
    }
    return this.fileLabel(c);
  }

  fileLabel(c: Call): string {
    const orig = (c.originalFilename || '').trim();
    if (orig) {
      return orig;
    }
    const u = c.fileUrl || '';
    const name = u.split('/').pop() || '';
    const base = name.replace(/\.[^/.]+$/, '') || c.id;
    return base;
  }

  /** Use API file URL as-is (relative `/uploads/...` works with dev proxy). */
  recordingAudioSrc(c: Call | null): string {
    const u = c?.fileUrl?.trim();
    return u || '';
  }

  get audioProgressPercent(): number {
    if (!this.audioDuration || !Number.isFinite(this.audioDuration)) {
      return 0;
    }
    return Math.min(
      100,
      Math.max(0, (this.audioCurrent / this.audioDuration) * 100)
    );
  }

  onRecordingLoadedMeta(ev: Event): void {
    const el = ev.target as HTMLAudioElement;
    const d = el.duration;
    this.audioDuration = Number.isFinite(d) ? d : 0;
  }

  onRecordingTimeUpdate(ev: Event): void {
    const el = ev.target as HTMLAudioElement;
    this.audioCurrent = el.currentTime;
    const d = el.duration;
    if (Number.isFinite(d) && d > 0) {
      this.audioDuration = d;
    }
  }

  toggleRecordingPlayback(): void {
    const el = this.recAudioRef?.nativeElement;
    if (!el) {
      return;
    }
    if (el.paused) {
      void el.play();
    } else {
      el.pause();
    }
  }

  seekRecordingScrub(ev: MouseEvent): void {
    const el = this.recAudioRef?.nativeElement;
    if (!el || !el.duration || !Number.isFinite(el.duration)) {
      return;
    }
    const row = ev.currentTarget as HTMLElement;
    const rect = row.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, x / rect.width));
    el.currentTime = pct * el.duration;
    this.audioCurrent = el.currentTime;
  }

  seekRecordingTo(seconds: number): void {
    const el = this.recAudioRef?.nativeElement;
    if (!el || !Number.isFinite(seconds) || seconds < 0) {
      return;
    }
    const d = el.duration;
    el.currentTime =
      Number.isFinite(d) && d > 0 ? Math.min(seconds, d) : seconds;
    this.audioCurrent = el.currentTime;
  }

  /** From transcript timestamp / line — switches to Recording and plays from that time */
  onTranscriptSeek(seconds: number): void {
    const el = this.recAudioRef?.nativeElement;
    if (!el) {
      return;
    }
    this.setMainTab('recording');
    this.seekRecordingTo(seconds);
    void el.play().catch(() => {
      /* autoplay may be blocked until user gesture — seek still applied */
    });
  }

  formatAudioClock(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return '0:00';
    }
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  setMainTab(tab: 'insights' | 'transcript' | 'recording'): void {
    this.mainTab = tab;
  }

  statusChipClass(status: string): string {
    switch (status) {
      case 'completed':
        return 'call-detail__chip--ok';
      case 'processing':
      case 'uploaded':
        return 'call-detail__chip--pending';
      case 'failed':
        return 'call-detail__chip--bad';
      default:
        return '';
    }
  }
}
