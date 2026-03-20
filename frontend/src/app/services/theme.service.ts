import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type ThemeId = 'dark' | 'light';

const STORAGE_KEY = 'calliq-theme';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly themeSubject = new BehaviorSubject<ThemeId>('dark');
  readonly theme$ = this.themeSubject.asObservable();

  get theme(): ThemeId {
    return this.themeSubject.value;
  }

  /** Apply persisted or default theme (call from APP_INITIALIZER). */
  initFromStorage(): void {
    const raw = localStorage.getItem(STORAGE_KEY);
    const next: ThemeId =
      raw === 'light' || raw === 'dark' ? raw : 'dark';
    this.apply(next);
    this.themeSubject.next(next);
  }

  setTheme(theme: ThemeId): void {
    localStorage.setItem(STORAGE_KEY, theme);
    this.apply(theme);
    this.themeSubject.next(theme);
  }

  toggle(): void {
    this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
  }

  private apply(theme: ThemeId): void {
    document.documentElement.setAttribute('data-theme', theme);
  }
}
