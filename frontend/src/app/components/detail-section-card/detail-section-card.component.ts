import { Component, Input } from '@angular/core';
import type { MetricTone } from '../../utils/metric-tone';

let sectionId = 0;

@Component({
  selector: 'app-detail-section-card',
  templateUrl: './detail-section-card.component.html',
  styleUrls: ['./detail-section-card.component.scss'],
})
export class DetailSectionCardComponent {
  /** Section heading */
  @Input() title = '';
  /** Optional pill next to title (e.g. score, status) */
  @Input() badge: string | null = null;
  /** Badge color band; omit for default accent pill */
  @Input() badgeTone: Exclude<MetricTone, 'none'> | null = null;
  /** Emphasize section (insight / key metric) */
  @Input() accent = false;

  readonly titleId = `detail-section-${++sectionId}`;
}
