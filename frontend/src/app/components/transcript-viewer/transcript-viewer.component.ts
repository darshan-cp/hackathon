import { Component, EventEmitter, Input, Output } from '@angular/core';
import {
  parseTranscriptTurns,
  transcriptFallbackTurn,
  TranscriptTurn,
} from '../../utils/transcript-parser';
import { splitProseIntoEstimatedTurns } from '../../utils/transcript-prose-split';
import { TranscriptSegment } from '../../models';

/** Above this length, plain prose is split into alternating turns (no AI segments). */
const MIN_SPLIT_LEN = 140;

@Component({
  selector: 'app-transcript-viewer',
  templateUrl: './transcript-viewer.component.html',
  styleUrls: ['./transcript-viewer.component.scss'],
})
export class TranscriptViewerComponent {
  @Input() transcript = '';
  @Input() notes = '';
  @Input() agentName = '';
  @Input() customerName = '';
  @Input() downloadFileName = 'call-transcript.txt';
  @Input() durationSeconds: number | null = null;
  /** When set (e.g. from AI analysis), drives time-stamped, speaker-labeled turns */
  @Input() segments: TranscriptSegment[] | null = null;
  /** When true and a recording exists, timestamps can seek playback */
  @Input() seekEnabled = false;
  /** Seconds from start of recording */
  @Output() seekToSeconds = new EventEmitter<number>();

  activeTab: 'notes' | 'transcript' = 'transcript';
  transcriptLayout: 'chat' | 'table' = 'chat';
  searchQuery = '';
  speakerFilter: 'all' | 'agent' | 'customer' | 'unknown' = 'all';
  feedback: 'up' | 'down' | null = null;

  private cacheKey = '';
  private cachedTurns: TranscriptTurn[] = [];

  get turns(): TranscriptTurn[] {
    const segKey = JSON.stringify(this.segments ?? []);
    const key = `${segKey}\0${this.transcript}\0${this.agentName}\0${this.customerName}\0${this.durationSeconds}`;
    if (key !== this.cacheKey) {
      this.cacheKey = key;
      this.cachedTurns = this.computeTurns();
    }
    return this.cachedTurns;
  }

  private computeTurns(): TranscriptTurn[] {
    const fromSegments = this.turnsFromSegments();
    if (fromSegments.length > 0) {
      return fromSegments;
    }

    const parsed = parseTranscriptTurns(this.transcript, {
      agentName: this.agentName,
      customerName: this.customerName,
    });

    if (parsed.length >= 2) {
      return parsed;
    }

    const raw = this.transcript.trim();
    if (!raw) {
      return [];
    }

    if (parsed.length === 1) {
      const t = parsed[0];
      const monolith =
        t.speakerKind === 'unknown' ||
        t.displayName === 'Transcript' ||
        (t.displayName.includes('&') && t.body.length > MIN_SPLIT_LEN);
      if (t.body.length >= MIN_SPLIT_LEN && monolith) {
        return splitProseIntoEstimatedTurns(raw, {
          durationSeconds: this.durationSeconds,
          agentName: this.agentName,
          customerName: this.customerName,
        });
      }
      return [t];
    }

    if (raw.length >= MIN_SPLIT_LEN) {
      return splitProseIntoEstimatedTurns(raw, {
        durationSeconds: this.durationSeconds,
        agentName: this.agentName,
        customerName: this.customerName,
      });
    }

    return [transcriptFallbackTurn(raw, {
      agentName: this.agentName,
      customerName: this.customerName,
    })];
  }

  private turnsFromSegments(): TranscriptTurn[] {
    const list = this.segments;
    if (!list?.length) {
      return [];
    }
    return list.map((s, idx) => {
      const kind = s.speaker;
      const displayName = this.displayNameForSegment(kind);
      const time = this.bracketTime(s.time_mmss);
      const offsetSec = this.mmssToSec(s.time_mmss, idx);
      return {
        displayName,
        speakerKind: kind,
        timeLabel: time,
        body: s.text,
        estimated: false,
        offsetSec,
      };
    });
  }

  private mmssToSec(mmss: string, index: number): number {
    const t = (mmss || '').trim();
    const m = t.match(/^(\d+):(\d{2})$/);
    if (m) {
      return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }
    return index * 8;
  }

  private displayNameForSegment(
    kind: TranscriptSegment['speaker']
  ): string {
    const agent = this.agentName.trim();
    const cust = this.customerName.trim();
    if (kind === 'agent') {
      return agent || 'Agent';
    }
    if (kind === 'customer') {
      return cust || 'Customer';
    }
    return 'Speaker';
  }

  private bracketTime(mmss: string): string {
    const t = (mmss || '').trim();
    if (!t) {
      return '[00:00]';
    }
    return t.startsWith('[') ? t : `[${t}]`;
  }

  get filteredTurns(): TranscriptTurn[] {
    let list = this.turns;
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.body.toLowerCase().includes(q) ||
          t.displayName.toLowerCase().includes(q) ||
          this.displaySingleTime(t).toLowerCase().includes(q)
      );
    }
    if (this.speakerFilter !== 'all') {
      list = list.filter((t) => t.speakerKind === this.speakerFilter);
    }
    return list;
  }

  get hasAnalyzedSegments(): boolean {
    return !!this.segments?.length;
  }

  get hasEstimatedTurns(): boolean {
    return this.turns.some((t) => t.estimated);
  }

  setLayout(layout: 'chat' | 'table'): void {
    this.transcriptLayout = layout;
  }

  formatOffset(sec: number | undefined): string {
    if (sec == null || Number.isNaN(sec)) {
      return '00:00';
    }
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  /** One on-screen time: absolute from start (no duplicate [t] and [+t]). */
  displaySingleTime(t: TranscriptTurn): string {
    const sec = this.seekSecondsForTurn(t);
    if (sec != null) {
      return `[${this.formatOffset(sec)}]`;
    }
    const raw = (t.timeLabel || '').trim();
    if (raw) {
      return raw.startsWith('[') ? raw : `[${raw}]`;
    }
    return '—';
  }

  seekSecondsForTurn(t: TranscriptTurn): number | null {
    if (t.offsetSec != null && Number.isFinite(t.offsetSec)) {
      return Math.max(0, t.offsetSec);
    }
    return this.parseTimeLabelToSec(t.timeLabel);
  }

  private parseTimeLabelToSec(label: string | null | undefined): number | null {
    if (!label) {
      return null;
    }
    const inner = label.replace(/^\[|\]$/g, '').trim();
    const parts = inner.split(':').map((p) => parseInt(p, 10));
    if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) {
      return null;
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return parts[0] * 60 + parts[1];
  }

  isSeekable(t: TranscriptTurn): boolean {
    return this.seekEnabled && this.seekSecondsForTurn(t) != null;
  }

  onSeekClick(t: TranscriptTurn): void {
    const sec = this.seekSecondsForTurn(t);
    if (sec == null || !this.seekEnabled) {
      return;
    }
    this.seekToSeconds.emit(sec);
  }

  initials(name: string): string {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2);
    if (parts.length === 0) {
      return '?';
    }
    return parts.map((p) => p[0].toUpperCase()).join('');
  }

  avatarClass(kind: TranscriptTurn['speakerKind']): string {
    switch (kind) {
      case 'agent':
        return 'transcript-viewer__avatar--agent';
      case 'customer':
        return 'transcript-viewer__avatar--customer';
      default:
        return 'transcript-viewer__avatar--other';
    }
  }

  rowClass(kind: TranscriptTurn['speakerKind']): string {
    switch (kind) {
      case 'customer':
        return 'transcript-viewer__msg--customer';
      case 'agent':
        return 'transcript-viewer__msg--agent';
      default:
        return 'transcript-viewer__msg--unknown';
    }
  }

  badgeClass(kind: TranscriptTurn['speakerKind']): string {
    switch (kind) {
      case 'agent':
        return 'transcript-viewer__badge--agent';
      case 'customer':
        return 'transcript-viewer__badge--customer';
      default:
        return 'transcript-viewer__badge--unknown';
    }
  }

  labelClass(kind: TranscriptTurn['speakerKind']): string {
    switch (kind) {
      case 'agent':
        return 'transcript-viewer__speaker-label--agent';
      case 'customer':
        return 'transcript-viewer__speaker-label--customer';
      default:
        return 'transcript-viewer__speaker-label--unknown';
    }
  }

  setTab(tab: 'notes' | 'transcript'): void {
    this.activeTab = tab;
  }

  setFeedback(which: 'up' | 'down'): void {
    this.feedback = this.feedback === which ? null : which;
  }

  downloadTranscript(): void {
    const body = this.buildDownloadBody();
    const blob = new Blob([body], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.safeFileName(this.downloadFileName);
    a.click();
    URL.revokeObjectURL(url);
  }

  private buildDownloadBody(): string {
    const rows =
      this.searchQuery.trim() || this.speakerFilter !== 'all'
        ? this.filteredTurns
        : this.turns;
    if (this.segments?.length && !this.hasEstimatedTurns) {
      return this.segments
        .map((s) => {
          const name = this.displayNameForSegment(s.speaker);
          const tm = this.bracketTime(s.time_mmss);
          return `${tm} ${name}: ${s.text}`;
        })
        .join('\n\n');
    }
    return rows
      .map((t) => {
        const tm = t.timeLabel || '[—]';
        return `${tm} ${t.displayName}: ${t.body}`;
      })
      .join('\n\n');
  }

  private safeFileName(name: string): string {
    return name.replace(/[^\w.\-]+/g, '_').slice(0, 120) || 'transcript.txt';
  }
}
