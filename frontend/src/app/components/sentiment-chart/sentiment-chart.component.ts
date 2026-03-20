import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { Chart, ChartConfiguration } from 'chart.js';
import { Subscription } from 'rxjs';
import { SentimentBucket } from '../../models';
import { ThemeService } from '../../services/theme.service';
import { chartAxisColors } from '../../utils/theme-chart';

@Component({
  selector: 'app-sentiment-chart',
  templateUrl: './sentiment-chart.component.html',
  styleUrls: ['./sentiment-chart.component.scss'],
})
export class SentimentChartComponent
  implements OnInit, AfterViewInit, OnChanges, OnDestroy
{
  @ViewChild('canvas', { static: false })
  canvasRef?: ElementRef<HTMLCanvasElement>;

  @Input() title = 'Sentiment distribution';
  @Input() buckets: SentimentBucket[] | null = null;
  @Input() loading = false;

  private chart: Chart | null = null;
  private themeSub?: Subscription;

  constructor(private theme: ThemeService) {}

  ngOnInit(): void {
    this.themeSub = this.theme.theme$.subscribe(() => this.scheduleRender());
  }

  ngAfterViewInit(): void {
    this.scheduleRender();
  }

  ngOnChanges(_changes: SimpleChanges): void {
    this.scheduleRender();
  }

  ngOnDestroy(): void {
    this.themeSub?.unsubscribe();
    this.destroyChart();
  }

  get hasData(): boolean {
    return !!this.buckets?.length;
  }

  private scheduleRender(): void {
    setTimeout(() => this.render(), 0);
  }

  private destroyChart(): void {
    this.chart?.destroy();
    this.chart = null;
  }

  private render(): void {
    const el = this.canvasRef?.nativeElement;
    if (!el) {
      return;
    }

    this.destroyChart();

    if (this.loading || !this.buckets?.length) {
      return;
    }

    const ctx = el.getContext('2d');
    if (!ctx) {
      return;
    }

    const labels = this.buckets.map((b) => b.label);
    const data = this.buckets.map((b) => b.count);
    const { tick, grid } = chartAxisColors();

    const config: ChartConfiguration = {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Calls',
            data,
            backgroundColor: [
              'rgba(239, 68, 68, 0.8)',
              'rgba(249, 115, 22, 0.8)',
              'rgba(234, 179, 8, 0.85)',
              'rgba(52, 211, 153, 0.85)',
              'rgba(16, 185, 129, 0.9)',
            ],
            borderRadius: 6,
            borderSkipped: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.parsed.y} calls`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              font: { size: 11 },
              maxRotation: 40,
              color: tick,
            },
          },
          y: {
            beginAtZero: true,
            grid: { color: grid },
            ticks: {
              precision: 0,
              stepSize: 1,
              color: tick,
            },
          },
        },
      },
    };

    this.chart = new Chart(ctx, config);
  }
}
