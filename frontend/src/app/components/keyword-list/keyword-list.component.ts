import { Component, Input } from '@angular/core';
import { KeywordCount } from '../../models';

@Component({
  selector: 'app-keyword-list',
  templateUrl: './keyword-list.component.html',
  styleUrls: ['./keyword-list.component.scss'],
})
export class KeywordListComponent {
  @Input() title = 'Top keywords';
  @Input() items: KeywordCount[] | null = null;
  @Input() loading = false;
  @Input() emptyMessage = 'No keywords yet.';

  get sortedItems(): KeywordCount[] {
    if (!this.items?.length) {
      return [];
    }
    return [...this.items].sort((a, b) => b.count - a.count);
  }
}
