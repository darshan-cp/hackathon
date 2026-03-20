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
import { ScoreTrendPoint } from '../../models';
import { ThemeService } from '../../services/theme.service';
import { chartAxisColors } from '../../utils/theme-chart';

@Component({
  selector: 'app-score-trend-chart',
  templateUrl: './score-trend-chart.component.html',
  styleUrls: ['./score-trend-chart.component.scss'],
})
export class ScoreTrendChartComponent
  implements OnInit, AfterViewInit, OnChanges, OnDestroy
{
  @ViewChild('canvas', { static: false })
  canvasRef?: ElementRef<HTMLCanvasElement>;

  @Input() title = 'Average call score trend';
  @Input() points: ScoreTrendPoint[] | null = null;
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
    return !!this.points?.length;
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

    if (this.loading || !this.points?.length) {
      return;
    }

    const ctx = el.getContext('2d');
    if (!ctx) {
      return;
    }

    const labels = this.points.map((p) => this.formatDateLabel(p.date));
    const scores = this.points.map((p) => p.avg_score);
    const { tick, grid } = chartAxisColors();

    const config: ChartConfiguration = {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Avg score',
            data: scores,
            borderColor: 'rgb(77, 92, 246)',
            backgroundColor: 'rgba(77, 92, 246, 0.14)',
            borderWidth: 2.5,
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: '#fff',
            pointBorderColor: 'rgb(77, 92, 246)',
            pointBorderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: { color: tick },
          },
          tooltip: {
            callbacks: {
              afterLabel: (ctx) => {
                const p = this.points?.[ctx.dataIndex];
                return p ? ` ${p.call_count} call(s)` : '';
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              font: { size: 10 },
              maxRotation: 45,
              color: tick,
            },
          },
          y: {
            min: 0,
            max: 10,
            grid: { color: grid },
            ticks: { stepSize: 2, color: tick },
          },
        },
      },
    };

    this.chart = new Chart(ctx, config);
  }

  private formatDateLabel(isoDate: string): string {
    const d = new Date(isoDate + 'T00:00:00.000Z');
    if (Number.isNaN(d.getTime())) {
      return isoDate;
    }
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  }
}
