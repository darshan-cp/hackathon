import { Component, Input } from '@angular/core';
import type { MetricTone } from '../../utils/metric-tone';

@Component({
  selector: 'app-metric-card',
  templateUrl: './metric-card.component.html',
  styleUrls: ['./metric-card.component.scss'],
})
export class MetricCardComponent {
  @Input() title = '';
  /** Raw metric; formatted with `decimals` when number. */
  @Input() value: number | string | null = null;
  @Input() loading = false;
  @Input() hint = '';
  /** When set and `value` is a number, use toFixed(decimals). */
  @Input() decimals: number | null = null;
  /** Value color band (quality / sentiment); omit when not applicable */
  @Input() tone: Exclude<MetricTone, 'none'> | null = null;

  get displayValue(): string {
    if (this.loading) {
      return '';
    }
    if (this.value === null || this.value === undefined) {
      return '—';
    }
    if (typeof this.value === 'number' && this.decimals !== null) {
      return this.value.toFixed(this.decimals);
    }
    return String(this.value);
  }
}
