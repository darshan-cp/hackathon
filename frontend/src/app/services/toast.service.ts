import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastPayload {
  id: number;
  message: string;
  variant: ToastVariant;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 0;

  readonly toast$ = new Subject<ToastPayload>();
  readonly dismiss$ = new Subject<number>();

  success(message: string, durationMs = 5000): void {
    this.show(message, 'success', durationMs);
  }

  error(message: string, durationMs = 6500): void {
    this.show(message, 'error', durationMs);
  }

  info(message: string, durationMs = 5000): void {
    this.show(message, 'info', durationMs);
  }

  private show(
    message: string,
    variant: ToastVariant,
    durationMs: number
  ): void {
    const id = ++this.nextId;
    this.toast$.next({ id, message: message.trim(), variant });
    window.setTimeout(() => this.dismiss$.next(id), durationMs);
  }
}
