import { Component, HostListener, OnInit } from '@angular/core';
import { ApiService } from '../../services/api.service';
import { Call } from '../../models';
import type { MetricTone } from '../../utils/metric-tone';
import {
  toneFromScoreOutOf10,
  toneFromSentimentLabel,
  toneFromSentimentScore,
} from '../../utils/metric-tone';

@Component({
  selector: 'app-calls-analysis',
  templateUrl: './calls-analysis.component.html',
  styleUrls: ['./calls-analysis.component.scss'],
})
export class CallsAnalysisComponent implements OnInit {
  calls: Call[] = [];
  searchQuery = '';
  loading = false;
  error: string | null = null;
  deletingId: string | null = null;
  /** When set, themed delete confirmation dialog is visible */
  deleteConfirmCall: Call | null = null;

  page = 1;
  pageSize = 20;
  total = 0;
  totalPages = 0;

  private searchDebounce: ReturnType<typeof setTimeout> | null = null;

  constructor(private api: ApiService) {}

  ngOnInit(): void {
    this.load();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscapeCloseDialog(ev: KeyboardEvent): void {
    if (this.deleteConfirmCall) {
      ev.preventDefault();
      this.cancelDeleteConfirm();
    }
  }

  load(): void {
    this.loading = true;
    this.error = null;
    this.api
      .listCalls({
        page: this.page,
        pageSize: this.pageSize,
        q: this.searchQuery.trim() || undefined,
      })
      .subscribe({
        next: (data) => {
          this.calls = data.calls ?? [];
          const total = data.total ?? data.count ?? 0;
          this.total = total;

          const rawPs = Number(data.pageSize);
          this.pageSize =
            Number.isFinite(rawPs) && rawPs >= 1 ? Math.floor(rawPs) : this.pageSize;

          let totalPages = Number(data.totalPages);
          if (!Number.isFinite(totalPages) || totalPages < 0) {
            totalPages =
              total === 0 ? 0 : Math.ceil(total / this.pageSize);
          }
          this.totalPages = totalPages;

          let p = Number(data.page);
          if (!Number.isFinite(p) || p < 1) {
            p = 1;
          }
          this.page = Math.max(1, Math.floor(p));

          if (
            total > 0 &&
            this.totalPages > 0 &&
            this.page > this.totalPages
          ) {
            this.page = this.totalPages;
            this.load();
            return;
          }
          this.loading = false;
        },
        error: () => {
          this.error = 'Could not load calls. Check that the API is running.';
          this.loading = false;
          this.calls = [];
          this.total = 0;
          this.totalPages = 0;
        },
      });
  }

  onSearchChange(): void {
    if (this.searchDebounce) {
      clearTimeout(this.searchDebounce);
    }
    this.searchDebounce = setTimeout(() => {
      this.searchDebounce = null;
      this.page = 1;
      this.load();
    }, 350);
  }

  onPageSizeChange(size: number | string): void {
    const n = typeof size === 'string' ? parseInt(size, 10) : size;
    if (!Number.isFinite(n) || n < 1 || n === this.pageSize) {
      return;
    }
    this.pageSize = n;
    this.page = 1;
    this.load();
  }

  goPrev(): void {
    if (this.page <= 1) {
      return;
    }
    this.page -= 1;
    this.load();
  }

  goNext(): void {
    if (this.page >= this.totalPages) {
      return;
    }
    this.page += 1;
    this.load();
  }

  get pageRangeStart(): number {
    if (this.total === 0) {
      return 0;
    }
    const page = Math.max(1, this.page);
    return (page - 1) * this.pageSize + 1;
  }

  get pageRangeEnd(): number {
    const page = Math.max(1, this.page);
    return Math.min(page * this.pageSize, this.total);
  }

  /** Safe page index for footer when API/state is inconsistent */
  get pageForDisplay(): number {
    return Math.max(1, this.page);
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

  /** Second row under title: show recording filename only when title is already participant names. */
  showSecondaryFileLine(c: Call): boolean {
    const hasNames =
      !!(c.agentName || '').trim() || !!(c.customerName || '').trim();
    return hasNames && !!this.fileLabel(c).trim();
  }

  statusClass(status: string): string {
    switch (status) {
      case 'completed':
        return 'calls__badge--ok';
      case 'processing':
      case 'uploaded':
        return 'calls__badge--pending';
      case 'failed':
        return 'calls__badge--bad';
      default:
        return '';
    }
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

  sentimentLabel(c: Call): string {
    const s = (c.sentiment || '').trim();
    return s || '—';
  }

  scoreTone(c: Call): MetricTone {
    return toneFromScoreOutOf10(c.overall_score);
  }

  sentimentCellTone(c: Call): MetricTone {
    const t = toneFromSentimentScore(c.sentiment_score);
    if (t !== 'none') {
      return t;
    }
    return toneFromSentimentLabel(c.sentiment);
  }

  deleteConfirmMessage(c: Call): string {
    const t = this.callTitle(c).trim();
    const label = t ? `“${t}”` : 'this call';
    return `This will permanently remove ${label} and its analysis. This cannot be undone.`;
  }

  openDeleteConfirm(c: Call, ev: Event): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.deleteConfirmCall = c;
  }

  cancelDeleteConfirm(): void {
    this.deleteConfirmCall = null;
  }

  confirmDelete(): void {
    const c = this.deleteConfirmCall;
    if (!c) {
      return;
    }
    this.deleteConfirmCall = null;
    this.deletingId = c.id;
    this.error = null;
    this.api.deleteCall(c.id).subscribe({
      next: () => {
        this.deletingId = null;
        this.load();
      },
      error: () => {
        this.error = 'Could not delete the call. Try again.';
        this.deletingId = null;
      },
    });
  }
}
