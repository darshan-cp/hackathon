import { Component, OnDestroy } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { HttpEventType } from '@angular/common/http';
import { Subscription, timer } from 'rxjs';
import { switchMap, take } from 'rxjs/operators';
import { ApiService } from '../../services/api.service';
import { ToastService } from '../../services/toast.service';
import { Call } from '../../models';

/** Align with backend default (MB → bytes). */
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const POLL_INTERVAL_MS = 2000;
const MAX_POLL_ATTEMPTS = 150;

function allowedMime(mime: string): boolean {
  const m = (mime || '').toLowerCase();
  return m.startsWith('audio/') || m.startsWith('video/');
}

@Component({
  selector: 'app-upload',
  templateUrl: './upload.component.html',
  styleUrls: ['./upload.component.scss'],
})
export class UploadComponent implements OnDestroy {
  readonly form: FormGroup;
  readonly maxFileBytes = MAX_FILE_BYTES;

  selectedFile: File | null = null;
  fileError: string | null = null;
  dragOver = false;

  /** idle | uploading | uploaded | processing | terminal | error */
  phase: 'idle' | 'uploading' | 'uploaded' | 'processing' | 'terminal' | 'error' =
    'idle';
  uploadProgress = 0;
  apiError: string | null = null;

  /** Last known call from API (updated after upload + polling). */
  call: Call | null = null;

  private uploadSub: Subscription | null = null;
  private pollSub: Subscription | null = null;

  constructor(
    private fb: FormBuilder,
    private api: ApiService,
    private router: Router,
    private toast: ToastService
  ) {
    this.form = this.fb.group({
      agentName: [''],
      customerName: [''],
      duration: [
        null as number | null,
        [Validators.min(0), this.wholeOrEmptyNumber],
      ],
      transcript: [''],
    });
  }

  ngOnDestroy(): void {
    this.cancelUpload();
    this.stopPolling();
  }

  private wholeOrEmptyNumber(control: AbstractControl): ValidationErrors | null {
    const v = control.value;
    if (v === null || v === undefined || v === '') {
      return null;
    }
    const n = Number(v);
    if (Number.isNaN(n) || n < 0) {
      return { duration: true };
    }
    return null;
  }

  onBrowseClick(fileInput: HTMLInputElement): void {
    fileInput.click();
  }

  onInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.assignFile(file);
    input.value = '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = true;
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = false;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = false;
    const file = event.dataTransfer?.files?.[0] ?? null;
    this.assignFile(file);
  }

  assignFile(file: File | null): void {
    this.fileError = null;
    this.apiError = null;
    if (!file) {
      this.selectedFile = null;
      return;
    }
    if (file.size <= 0) {
      this.selectedFile = null;
      this.fileError = 'File is empty.';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      this.selectedFile = null;
      this.fileError = `File is too large (max ${MAX_FILE_BYTES / (1024 * 1024)} MB).`;
      return;
    }
    if (!allowedMime(file.type)) {
      this.selectedFile = null;
      this.fileError =
        'Invalid file type. Use audio or video (e.g. mp3, wav, mp4).';
      return;
    }
    this.selectedFile = file;
  }

  clearFile(): void {
    this.selectedFile = null;
    this.fileError = null;
  }

  submit(): void {
    this.apiError = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (!this.selectedFile) {
      this.fileError = 'Select or drop a file.';
      return;
    }

    this.cancelUpload();
    this.stopPolling();

    const rawDur = this.form.value.duration;
    const duration =
      rawDur === null || rawDur === '' || rawDur === undefined
        ? undefined
        : Number(rawDur);
    const transcript = (this.form.value.transcript as string)?.trim() || undefined;
    const agentName = (this.form.value.agentName as string)?.trim() || undefined;
    const customerName =
      (this.form.value.customerName as string)?.trim() || undefined;

    this.phase = 'uploading';
    this.uploadProgress = 0;
    this.call = null;

    this.uploadSub = this.api
      .uploadCallWithProgress(this.selectedFile, {
        duration,
        transcript,
        agentName,
        customerName,
      })
      .subscribe({
        next: (event) => {
          if (event.type === HttpEventType.UploadProgress) {
            if (event.total && event.total > 0) {
              this.uploadProgress = Math.round(
                (100 * event.loaded) / event.total
              );
            }
          }
          if (event.type === HttpEventType.Response) {
            const body = event.body;
            if (body?.success && body.data?.call) {
              this.uploadProgress = 100;
              this.call = body.data.call;
              this.phase = 'uploaded';
              this.notifyUploadSuccessToast();
              if (this.call.status === 'processing') {
                this.phase = 'processing';
                this.startPolling(this.call.id);
              } else {
                this.phase = 'terminal';
              }
            } else {
              this.phase = 'error';
              this.apiError = 'Unexpected response from server.';
            }
          }
        },
        error: (err) => {
          this.phase = 'error';
          this.uploadProgress = 0;
          this.apiError = this.mapHttpError(err);
          this.toast.error(this.apiError);
        },
      });
  }

  private mapHttpError(err: unknown): string {
    const e = err as {
      status?: number;
      error?: { error?: { message?: string; code?: string } };
      message?: string;
    };
    if (e.status === 413) {
      return 'File too large for the server.';
    }
    if (e.status === 400) {
      return (
        e.error?.error?.message ||
        'Upload rejected (invalid file or request).'
      );
    }
    return e.error?.error?.message || e.message || 'Upload failed.';
  }

  private startPolling(callId: string): void {
    this.stopPolling();
    this.pollSub = timer(0, POLL_INTERVAL_MS)
      .pipe(
        take(MAX_POLL_ATTEMPTS),
        switchMap(() => this.api.getCall(callId))
      )
      .subscribe({
        next: (c) => {
          const wasProcessing = this.call?.status === 'processing';
          this.call = c;
          if (c.status !== 'processing') {
            this.stopPolling();
            this.phase = 'terminal';
            if (wasProcessing && c.status === 'completed') {
              this.notifyProcessingCompleteToast();
            } else if (wasProcessing && c.status === 'failed') {
              this.toast.error(
                'This call failed during processing. Open the call for details.'
              );
            }
          }
        },
        error: () => {
          this.stopPolling();
          this.apiError = 'Could not refresh processing status.';
        },
        complete: () => {
          if (this.call?.status === 'processing') {
            this.apiError =
              'Still processing after several minutes. Open call detail to refresh.';
            this.phase = 'terminal';
          }
        },
      });
  }

  private stopPolling(): void {
    this.pollSub?.unsubscribe();
    this.pollSub = null;
  }

  private cancelUpload(): void {
    this.uploadSub?.unsubscribe();
    this.uploadSub = null;
  }

  goToDetail(): void {
    if (this.call?.id) {
      void this.router.navigate(['/calls', this.call.id]);
    }
  }

  close(): void {
    this.cancelUpload();
    this.stopPolling();
    void this.router.navigate(['/dashboard']);
  }

  /** Shown after upload when agent/customer names are blank (prefers stored original filename). */
  uploadFileLabel(c: Call): string {
    const orig = (c.originalFilename || '').trim();
    if (orig) {
      return orig;
    }
    const u = c.fileUrl || '';
    const name = u.split('/').pop();
    return name || c.id;
  }

  /** Toast when analysis finishes after an initial “processing” response. */
  private notifyProcessingCompleteToast(): void {
    const c = this.call;
    const who = c ? this.participantsLine(c) : '';
    const label = who ? ` — ${who}` : '';
    this.toast.success(`Processing complete${label}. Your call is ready to review.`);
  }

  private participantsLine(c: Call): string {
    const a = (c.agentName || '').trim();
    const u = (c.customerName || '').trim();
    if (a && u) {
      return `${a} · ${u}`;
    }
    if (a) {
      return a;
    }
    if (u) {
      return u;
    }
    const f = this.uploadFileLabel(c);
    if (f && f !== c.id) {
      return f;
    }
    return '';
  }

  private notifyUploadSuccessToast(): void {
    const c = this.call;
    if (!c) {
      this.toast.success('Upload received. Your call was saved.');
      return;
    }
    const who = this.participantsLine(c);
    const label = who ? ` — ${who}` : '';
    if (c.status === 'completed') {
      this.toast.success(`Upload complete${label}.`);
    } else {
      this.toast.success(
        `Upload received${label}. Transcription and analysis are running.`
      );
    }
  }

  reset(): void {
    this.cancelUpload();
    this.stopPolling();
    this.form.reset({
      agentName: '',
      customerName: '',
      duration: null,
      transcript: '',
    });
    this.selectedFile = null;
    this.fileError = null;
    this.apiError = null;
    this.uploadProgress = 0;
    this.phase = 'idle';
    this.call = null;
  }
}
