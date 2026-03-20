import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { ToastPayload, ToastService } from '../../services/toast.service';

@Component({
  selector: 'app-toast-container',
  templateUrl: './toast-container.component.html',
  styleUrls: ['./toast-container.component.scss'],
})
export class ToastContainerComponent implements OnInit, OnDestroy {
  toasts: ToastPayload[] = [];
  private subs = new Subscription();

  constructor(private toast: ToastService) {}

  ngOnInit(): void {
    this.subs.add(
      this.toast.toast$.subscribe((p) => {
        this.toasts = [...this.toasts, p];
      })
    );
    this.subs.add(
      this.toast.dismiss$.subscribe((id) => {
        this.toasts = this.toasts.filter((t) => t.id !== id);
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  trackById(_i: number, t: ToastPayload): number {
    return t.id;
  }
}
