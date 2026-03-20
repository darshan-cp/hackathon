import { DOCUMENT } from '@angular/common';
import {
  Component,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService } from '../../services/auth.service';
import { ThemeService } from '../../services/theme.service';

/** Viewport min-width at which the persistent sidebar is shown (drawer below this). */
const SHELL_DESKTOP_MIN_PX = 1024;

@Component({
  selector: 'app-shell',
  templateUrl: './app-shell.component.html',
  styleUrls: ['./app-shell.component.scss'],
})
export class AppShellComponent implements OnInit, OnDestroy {
  readonly title = 'CallIQ';

  callsNavActive = false;

  /** Mobile / tablet drawer open state */
  navOpen = false;

  private sub?: Subscription;

  constructor(
    public auth: AuthService,
    public theme: ThemeService,
    private router: Router,
    @Inject(DOCUMENT) private document: Document
  ) {}

  ngOnInit(): void {
    this.syncNav(this.router.url);
    this.sub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        this.syncNav(e.urlAfterRedirects);
        this.closeNav();
      });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.document.body.classList.remove('shell-nav-lock');
  }

  toggleNav(): void {
    this.navOpen = !this.navOpen;
    this.syncBodyScrollLock();
  }

  closeNav(): void {
    if (!this.navOpen) {
      return;
    }
    this.navOpen = false;
    this.syncBodyScrollLock();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.viewportWidth() >= SHELL_DESKTOP_MIN_PX) {
      this.closeNav();
    }
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closeNav();
    }
  }

  private viewportWidth(): number {
    return this.document.defaultView?.innerWidth ?? SHELL_DESKTOP_MIN_PX;
  }

  private syncBodyScrollLock(): void {
    this.document.body.classList.toggle('shell-nav-lock', this.navOpen);
  }

  initials(email: string | undefined): string {
    if (!email) {
      return '?';
    }
    const local = email.split('@')[0] || email;
    const parts = local.replace(/[._-]+/g, ' ').trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase().slice(0, 2);
    }
    return local.slice(0, 2).toUpperCase();
  }

  displayRole(role: string | undefined): string {
    if (!role) {
      return '';
    }
    return role.charAt(0).toUpperCase() + role.slice(1);
  }

  /** Friendly name from email local-part for sidebar (e.g. jane.doe → Jane Doe). */
  displayName(email: string | undefined): string {
    if (!email) {
      return '';
    }
    const local = (email.split('@')[0] || '').trim();
    if (!local) {
      return email;
    }
    return local
      .replace(/[._-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  /** Subtitle under name — matches product roles in UI mock. */
  roleSubtitle(role: string | undefined): string {
    if (role === 'admin') {
      return 'Administrator';
    }
    if (role === 'user') {
      return 'Sales Manager';
    }
    return this.displayRole(role);
  }

  toggleDarkMode(): void {
    this.theme.setTheme(this.theme.theme === 'dark' ? 'light' : 'dark');
  }

  private syncNav(url: string): void {
    this.callsNavActive = url.split('?')[0].startsWith('/calls');
  }
}
