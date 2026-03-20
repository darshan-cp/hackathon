import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { catchError, map, tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { AuthPayload, AuthUser } from '../models';

const TOKEN_KEY = 'hackathon_access_token';
const USER_KEY = 'hackathon_user';

interface ApiBody<T> {
  success: boolean;
  data: T;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly baseUrl = environment.apiUrl;

  private readonly userSubject = new BehaviorSubject<AuthUser | null>(
    this.readStoredUser()
  );

  readonly user$ = this.userSubject.asObservable();

  constructor(private http: HttpClient, private router: Router) {
    this.hydrateFromStorage();
  }

  get currentUser(): AuthUser | null {
    return this.userSubject.value;
  }

  isAuthenticated(): boolean {
    return !!this.getToken();
  }

  isAdmin(): boolean {
    return this.currentUser?.role === 'admin';
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  login(email: string, password: string): Observable<AuthPayload> {
    return this.http
      .post<ApiBody<AuthPayload>>(`${this.baseUrl}/auth/login`, {
        email,
        password,
      })
      .pipe(
        map((r) => r.data),
        tap((data) => this.persistSession(data)),
        catchError((err) => throwError(() => err))
      );
  }

  signup(email: string, password: string): Observable<AuthPayload> {
    return this.http
      .post<ApiBody<AuthPayload>>(`${this.baseUrl}/auth/signup`, {
        email,
        password,
      })
      .pipe(
        map((r) => r.data),
        tap((data) => this.persistSession(data)),
        catchError((err) => throwError(() => err))
      );
  }

  /** Validate token with API and refresh cached user. On failure clears session and emits null. */
  refreshSession(): Observable<AuthUser | null> {
    const token = this.getToken();
    if (!token) {
      this.clearSession();
      return of(null);
    }
    return this.http
      .get<ApiBody<{ user: AuthUser }>>(`${this.baseUrl}/auth/me`)
      .pipe(
        map((r) => r.data.user),
        tap((user) => {
          this.userSubject.next(user);
          localStorage.setItem(USER_KEY, JSON.stringify(user));
        }),
        catchError(() => {
          this.clearSession();
          return of(null);
        })
      );
  }

  logout(): void {
    this.clearSession();
    void this.router.navigate(['/login']);
  }

  private hydrateFromStorage(): void {
    if (!this.getToken()) {
      this.userSubject.next(null);
      return;
    }
    this.userSubject.next(this.readStoredUser());
  }

  private persistSession(data: AuthPayload): void {
    localStorage.setItem(TOKEN_KEY, data.accessToken);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    this.userSubject.next(data.user);
  }

  private clearSession(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this.userSubject.next(null);
  }

  private readStoredUser(): AuthUser | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  }
}
