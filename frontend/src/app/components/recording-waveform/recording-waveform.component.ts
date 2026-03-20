import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { TranscriptSegment } from '../../models';

export interface SpeakerTimelineBlock {
  start: number;
  end: number;
  speaker: TranscriptSegment['speaker'];
  wpm: number | null;
  preview: string;
}

@Component({
  selector: 'app-recording-waveform',
  templateUrl: './recording-waveform.component.html',
  styleUrls: ['./recording-waveform.component.scss'],
})
export class RecordingWaveformComponent
  implements OnChanges, OnDestroy, AfterViewInit
{
  @Input() audioUrl = '';
  /** From `<audio>` metadata or call record — used when decode not ready */
  @Input() fallbackDurationSec: number | null = null;
  /** From `<audio>` element after loadedmetadata — matches file; preferred over DB when set */
  @Input() mediaDurationSec: number | null = null;
  @Input() segments: TranscriptSegment[] | null = null;
  @Input() agentName = '';
  @Input() customerName = '';
  @Input() playheadSec = 0;

  @Output() seekTo = new EventEmitter<number>();

  @ViewChild('waveCanvas') waveCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('waveWrap') waveWrap?: ElementRef<HTMLDivElement>;

  waveLoading = false;
  waveError: string | null = null;
  decodedDuration = 0;
  private peaks: number[] | null = null;
  private fetchSub: Subscription | null = null;
  private lastDrawnUrl = '';
  private resizeObs: ResizeObserver | null = null;
  /** Avoid infinite rAF when layout width is still 0 */
  private drawWidthRetry = 0;

  speakerBlocks: SpeakerTimelineBlock[] = [];

  constructor(
    private http: HttpClient,
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef
  ) {}

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.attachWaveResizeObserver();
      this.drawWaveform();
    }, 0);
  }

  ngOnChanges(ch: SimpleChanges): void {
    if (ch.audioUrl || ch.fallbackDurationSec) {
      this.maybeLoadWaveform();
    }
    if (
      ch.segments ||
      ch.fallbackDurationSec ||
      ch.mediaDurationSec ||
      ch.agentName ||
      ch.customerName
    ) {
      this.rebuildSpeakerBlocks();
    }
  }

  ngOnDestroy(): void {
    this.fetchSub?.unsubscribe();
    this.detachWaveResizeObserver();
  }

  @HostListener('window:resize')
  onResize(): void {
    this.drawWaveform();
  }

  get agentLaneLabel(): string {
    const n = this.agentName.trim();
    return n ? n : 'Agent';
  }

  get customerLaneLabel(): string {
    const n = this.customerName.trim();
    return n ? n : 'Customer';
  }

  /**
   * Timeline length for UI: real audio length when known, never inflated by bad transcript times.
   */
  get totalTimelineSec(): number {
    const cap = this.authoritativeAudioSec;
    if (cap > 0) {
      return cap;
    }
    let t = 1;
    for (const b of this.speakerBlocks) {
      t = Math.max(t, b.end);
    }
    return t > 0 ? t : 1;
  }

  /** Best-known file duration: decoded buffer > audio element > DB fallback */
  private get authoritativeAudioSec(): number {
    if (this.decodedDuration > 0) {
      return this.decodedDuration;
    }
    const media = Number(this.mediaDurationSec);
    if (Number.isFinite(media) && media > 0) {
      return media;
    }
    const fb = Number(this.fallbackDurationSec);
    if (Number.isFinite(fb) && fb > 0) {
      return fb;
    }
    return 0;
  }

  get playheadPercent(): number {
    const d = this.totalTimelineSec;
    if (d <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, (this.playheadSec / d) * 100));
  }

  get hasUnknownBlocks(): boolean {
    return this.speakerBlocks.some((b) => b.speaker === 'unknown');
  }

  get waveformReady(): boolean {
    return !this.waveLoading && !this.waveError && !!this.peaks?.length;
  }

  get timeTickMarks(): { pct: number; label: string }[] {
    const d = this.totalTimelineSec;
    if (d <= 0) {
      return [];
    }
    const target = 5;
    const step = Math.max(10, Math.ceil(d / target / 10) * 10);
    const out: { pct: number; label: string }[] = [{ pct: 0, label: '0:00' }];
    for (let t = step; t < d; t += step) {
      out.push({ pct: (t / d) * 100, label: this.formatClock(t) });
    }
    if (out[out.length - 1].pct < 99) {
      out.push({ pct: 100, label: this.formatClock(d) });
    }
    return out;
  }

  blocksForLane(
    speaker: TranscriptSegment['speaker']
  ): SpeakerTimelineBlock[] {
    return this.speakerBlocks.filter((b) => b.speaker === speaker);
  }

  blockStyle(b: SpeakerTimelineBlock): { left: string; width: string } {
    const d = this.totalTimelineSec;
    const left = (b.start / d) * 100;
    const w = Math.max(0, ((b.end - b.start) / d) * 100);
    return { left: `${left}%`, width: `${w}%` };
  }

  /**
   * Samples normalized peaks for [startSec, endSec] mapped against decoded audio duration.
   */
  samplePeaksForRange(
    startSec: number,
    endSec: number,
    targetBins = 48
  ): number[] {
    const peaks = this.peaks;
    const dur = this.decodedDuration;
    if (!peaks?.length || dur <= 0 || endSec <= startSec) {
      return [];
    }
    const t0 = Math.max(0, startSec);
    const t1 = Math.min(endSec, dur);
    if (t1 <= t0) {
      return [];
    }
    const n = peaks.length;
    const i0 = Math.min(n - 1, Math.floor((t0 / dur) * n));
    const i1 = Math.min(n, Math.ceil((t1 / dur) * n));
    const slice = peaks.slice(i0, Math.max(i0 + 1, i1));
    if (slice.length <= targetBins) {
      return slice;
    }
    const out: number[] = [];
    const step = slice.length / targetBins;
    for (let k = 0; k < targetBins; k++) {
      out.push(slice[Math.min(slice.length - 1, Math.floor(k * step))]);
    }
    return out;
  }

  /** SVG path in 0–100 × 0–32 viewBox: symmetric waveform for one speaker turn. */
  turnWavePath(b: SpeakerTimelineBlock): string {
    const samples = this.samplePeaksForRange(b.start, b.end, 56);
    const w = 100;
    const h = 32;
    const mid = h / 2;
    const maxAmp = h * 0.4;
    if (samples.length === 0) {
      const t = 0.85;
      return `M 0 ${mid - t} L ${w} ${mid - t} L ${w} ${mid + t} L 0 ${mid + t} Z`;
    }
    if (samples.length === 1) {
      const a = samples[0] * maxAmp;
      const cx = w / 2;
      return `M 0 ${mid} L ${cx} ${mid - a} L ${w} ${mid} L ${cx} ${mid + a} Z`;
    }
    const step = w / (samples.length - 1);
    let d = `M 0 ${mid}`;
    for (let i = 0; i < samples.length; i++) {
      const x = i * step;
      const y = mid - samples[i] * maxAmp;
      d += ` L ${x} ${y}`;
    }
    for (let i = samples.length - 1; i >= 0; i--) {
      const x = i * step;
      const y = mid + samples[i] * maxAmp;
      d += ` L ${x} ${y}`;
    }
    d += ' Z';
    return d;
  }

  blockTitle(b: SpeakerTimelineBlock): string {
    const tempo =
      b.wpm != null && Number.isFinite(b.wpm)
        ? ` ~${Math.round(b.wpm)} words/min`
        : '';
    const clip =
      b.preview.length > 120 ? b.preview.slice(0, 117) + '…' : b.preview;
    return clip ? `${clip}${tempo}` : tempo.trim() || 'Turn';
  }

  onSeekClick(ev: MouseEvent): void {
    const el = ev.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, x / rect.width));
    this.seekTo.emit(pct * this.totalTimelineSec);
  }

  /** Loudness track: ignore clicks until the canvas has real dimensions and peaks. */
  onWaveTrackClick(ev: MouseEvent): void {
    if (!this.waveformReady || !this.peaks?.length) {
      return;
    }
    this.onSeekClick(ev);
  }

  private maybeLoadWaveform(): void {
    const url = this.audioUrl?.trim();
    if (!url) {
      this.detachWaveResizeObserver();
      this.waveError = null;
      this.peaks = null;
      this.decodedDuration = 0;
      this.lastDrawnUrl = '';
      return;
    }
    if (url === this.lastDrawnUrl && this.peaks?.length) {
      return;
    }
    this.fetchSub?.unsubscribe();
    this.detachWaveResizeObserver();
    this.drawWidthRetry = 0;
    this.waveLoading = true;
    this.waveError = null;
    this.peaks = null;
    this.decodedDuration = 0;

    this.fetchSub = this.http.get(url, { responseType: 'arraybuffer' }).subscribe({
      next: (buf) => {
        this.lastDrawnUrl = url;
        this.decodeBuffer(buf);
      },
      error: () => {
        this.waveLoading = false;
        this.lastDrawnUrl = '';
        this.waveError = 'Could not load audio for the waveform.';
      },
    });
  }

  private decodeBuffer(buf: ArrayBuffer): void {
    const copy = buf.slice(0);
    const AC =
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext || AudioContext;
    const ctx = new AC();
    ctx.decodeAudioData(
      copy,
      (audioBuf) => {
        this.decodedDuration = audioBuf.duration || 0;
        queueMicrotask(() => {
          this.peaks = this.computePeaks(audioBuf);
          this.waveLoading = false;
          this.rebuildSpeakerBlocks();
          this.cdr.detectChanges();
          requestAnimationFrame(() => {
            this.drawWaveform();
            this.attachWaveResizeObserver();
            requestAnimationFrame(() => this.drawWaveform());
          });
        });
      },
      () => {
        this.waveLoading = false;
        this.waveError = 'Could not decode this audio format in the browser.';
      }
    );
  }

  private computePeaks(audioBuf: AudioBuffer): number[] {
    const ch0 = audioBuf.getChannelData(0);
    const ch1 =
      audioBuf.numberOfChannels > 1
        ? audioBuf.getChannelData(1)
        : null;
    const len = ch0.length;
    const wrap = this.waveWrap?.nativeElement;
    const w = wrap?.clientWidth || 640;
    const buckets = Math.min(2400, Math.max(400, Math.floor(w * 3)));
    const block = Math.max(1, Math.floor(len / buckets));
    const peaks: number[] = [];
    let max = 0.0001;
    for (let i = 0; i < buckets; i++) {
      const start = i * block;
      const end = Math.min(len, start + block);
      let peak = 0;
      for (let j = start; j < end; j++) {
        const a = Math.abs(ch0[j]);
        const b = ch1 ? Math.abs(ch1[j]) : a;
        const v = (a + b) / (ch1 ? 2 : 1);
        if (v > peak) {
          peak = v;
        }
      }
      peaks.push(peak);
      if (peak > max) {
        max = peak;
      }
    }
    for (let i = 0; i < peaks.length; i++) {
      peaks[i] = Math.min(1, peaks[i] / max);
    }
    return peaks;
  }

  private attachWaveResizeObserver(): void {
    this.detachWaveResizeObserver();
    const el = this.waveWrap?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    this.resizeObs = new ResizeObserver(() => {
      this.drawWaveform();
    });
    this.resizeObs.observe(el);
  }

  private detachWaveResizeObserver(): void {
    this.resizeObs?.disconnect();
    this.resizeObs = null;
  }

  private drawWaveform(): void {
    const canvas = this.waveCanvas?.nativeElement;
    const wrap = this.waveWrap?.nativeElement;
    if (!canvas || !wrap || !this.peaks?.length) {
      return;
    }

    const wCss = wrap.clientWidth;
    if (wCss < 2) {
      if (this.drawWidthRetry < 16) {
        this.drawWidthRetry++;
        requestAnimationFrame(() => this.drawWaveform());
      }
      return;
    }
    this.drawWidthRetry = 0;
    const rawH = getComputedStyle(this.host.nativeElement)
      .getPropertyValue('--rw-wave-h')
      .trim();
    const parsedH = parseFloat(rawH);
    const hCss =
      Number.isFinite(parsedH) && parsedH > 0
        ? Math.round(parsedH)
        : 40;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(wCss * dpr));
    canvas.height = Math.floor(hCss * dpr);
    canvas.style.width = `${wCss}px`;
    canvas.style.height = `${hCss}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const hostStyles = getComputedStyle(this.host.nativeElement);
    const waveHi = hostStyles.getPropertyValue('--rw-wave-hi').trim() || '#64748b';
    const waveLo = hostStyles.getPropertyValue('--rw-wave-lo').trim() || '#94a3b8';
    const bg = hostStyles.getPropertyValue('--rw-bg').trim() || '#0f1419';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, wCss, hCss);

    const mid = hCss / 2;
    const n = this.peaks.length;
    const barW = wCss / n;
    const gap = Math.max(0, barW * 0.15);

    for (let i = 0; i < n; i++) {
      const amp = this.peaks[i] * mid * 0.92;
      const x = i * barW;
      ctx.fillStyle = waveHi;
      ctx.fillRect(x + gap / 2, mid - amp, Math.max(0.5, barW - gap), amp * 2);
    }

    ctx.strokeStyle = waveLo;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(wCss, mid);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private rebuildSpeakerBlocks(): void {
    const segs = this.segments;
    if (!segs?.length) {
      this.speakerBlocks = [];
      return;
    }

    const sorted = [...segs].map((s, idx) => ({
      seg: s,
      start: this.mmssToSec(s.time_mmss, idx),
    }));
    sorted.sort((a, b) => a.start - b.start);

    let transcriptExtent = 1;
    for (const x of sorted) {
      transcriptExtent = Math.max(transcriptExtent, x.start + 2);
    }
    const audioCap = this.authoritativeAudioSec;
    const timelineEnd =
      audioCap > 0 ? audioCap : Math.max(transcriptExtent, 1);

    const blocks: SpeakerTimelineBlock[] = [];
    for (let i = 0; i < sorted.length; i++) {
      let start = Math.max(0, sorted[i].start);
      if (start >= timelineEnd) {
        continue;
      }
      const nextStart =
        i + 1 < sorted.length ? sorted[i + 1].start : timelineEnd;
      const end = Math.min(
        timelineEnd,
        Math.max(start + 0.25, nextStart)
      );
      if (end <= start) {
        continue;
      }
      const text = (sorted[i].seg.text || '').trim();
      const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
      const dur = end - start;
      let wpm: number | null = null;
      if (dur >= 0.4 && words > 0) {
        wpm = (words / dur) * 60;
        if (!Number.isFinite(wpm) || wpm > 400) {
          wpm = null;
        }
      }

      blocks.push({
        start,
        end,
        speaker: sorted[i].seg.speaker,
        wpm,
        preview: text,
      });
    }
    this.speakerBlocks = blocks;
  }

  private mmssToSec(mmss: string, index: number): number {
    const t = (mmss || '').trim();
    const m = t.match(/^(\d+):(\d{2})$/);
    if (m) {
      return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }
    return index * 8;
  }

  private formatClock(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return '0:00';
    }
    const s = Math.floor(seconds);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, '0')}`;
  }
}
