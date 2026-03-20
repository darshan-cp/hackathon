import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../services/api.service';
import {
  Call,
  DashboardChartsData,
  DashboardMetrics,
  HealthData,
} from '../../models';
import type { MetricTone } from '../../utils/metric-tone';
import { toneFromScoreOutOf10, toneFromSentimentScore } from '../../utils/metric-tone';

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
})
export class DashboardComponent implements OnInit {
  health: HealthData | null = null;
  metrics: DashboardMetrics | null = null;
  charts: DashboardChartsData | null = null;
  recentCalls: Call[] = [];

  errorHealth: string | null = null;
  errorMetrics: string | null = null;
  errorCharts: string | null = null;
  errorRecentCalls: string | null = null;

  loadingHealth = false;
  loadingMetrics = false;
  loadingCharts = false;
  loadingRecentCalls = false;

  constructor(private api: ApiService) {}

  get loadingAny(): boolean {
    return (
      this.loadingHealth ||
      this.loadingMetrics ||
      this.loadingCharts ||
      this.loadingRecentCalls
    );
  }

  /** Dashboard metric card tone for avg score (0–10). */
  get avgScoreCardTone(): Exclude<MetricTone, 'none'> | null {
    const t = toneFromScoreOutOf10(this.metrics?.avg_call_score);
    return t === 'none' ? null : t;
  }

  /** Dashboard metric card tone for avg sentiment (0–1 or mapped). */
  get avgSentimentCardTone(): Exclude<MetricTone, 'none'> | null {
    const t = toneFromSentimentScore(this.metrics?.avg_sentiment);
    return t === 'none' ? null : t;
  }

  refreshAll(): void {
    this.loadHealth();
    this.loadMetrics();
    this.loadCharts();
    this.loadRecentCalls();
  }

  ngOnInit(): void {
    this.loadHealth();
    this.loadMetrics();
    this.loadCharts();
    this.loadRecentCalls();
  }

  loadHealth(): void {
    this.loadingHealth = true;
    this.errorHealth = null;
    this.api.getHealth().subscribe({
      next: (h) => {
        this.health = h;
        this.loadingHealth = false;
      },
      error: () => {
        this.errorHealth = 'Health check failed.';
        this.loadingHealth = false;
      },
    });
  }

  loadMetrics(): void {
    this.loadingMetrics = true;
    this.errorMetrics = null;
    this.api.getDashboardMetrics().subscribe({
      next: (m) => {
        this.metrics = m;
        this.loadingMetrics = false;
      },
      error: () => {
        this.errorMetrics = 'Metrics failed to load.';
        this.loadingMetrics = false;
      },
    });
  }

  loadCharts(): void {
    this.loadingCharts = true;
    this.errorCharts = null;
    this.api.getDashboardCharts(90).subscribe({
      next: (c) => {
        this.charts = c;
        this.loadingCharts = false;
      },
      error: () => {
        this.errorCharts = 'Charts failed to load.';
        this.loadingCharts = false;
      },
    });
  }

  loadRecentCalls(): void {
    this.loadingRecentCalls = true;
    this.errorRecentCalls = null;
    this.api.listCalls({ page: 1, pageSize: 5 }).subscribe({
      next: (data) => {
        this.recentCalls = data.calls ?? [];
        this.loadingRecentCalls = false;
      },
      error: () => {
        this.errorRecentCalls = 'Could not load recent calls.';
        this.recentCalls = [];
        this.loadingRecentCalls = false;
      },
    });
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
    const name = u.split('/').pop();
    return name || c.id;
  }

  showSecondaryFileLine(c: Call): boolean {
    const hasNames =
      !!(c.agentName || '').trim() || !!(c.customerName || '').trim();
    return hasNames && !!this.fileLabel(c).trim();
  }

  formatDurationCell(c: Call): string {
    if (c.duration == null) {
      return '—';
    }
    const s = Math.round(Number(c.duration));
    if (!Number.isFinite(s) || s < 0) {
      return '—';
    }
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m > 0) {
      return `${m}m ${r}s`;
    }
    return `${s}s`;
  }

  scoreLabel(c: Call): string {
    if (c.overall_score == null) {
      return '—';
    }
    const n = Number(c.overall_score);
    if (Number.isNaN(n)) {
      return '—';
    }
    return n.toFixed(1);
  }

  scoreTone(c: Call): MetricTone {
    return toneFromScoreOutOf10(c.overall_score);
  }
}
