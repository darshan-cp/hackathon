import { Component } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';

/** Shown in demo banner — align with `npm run seed:admin` (see backend .env). */
export const DEMO_EMAIL = 'admin@calliq.com';
export const DEMO_PASSWORD = 'admin123';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent {
  readonly demoEmail = DEMO_EMAIL;
  readonly demoPassword = DEMO_PASSWORD;

  readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  submitting = false;
  errorMessage: string | null = null;
  passwordVisible = false;

  constructor(
    private fb: FormBuilder,
    private auth: AuthService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  fillDemo(): void {
    this.form.patchValue({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
    });
  }

  onForgotClick(event: Event): void {
    event.preventDefault();
    // Placeholder until password reset flow exists
  }

  submit(): void {
    this.errorMessage = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.value as {
      email: string;
      password: string;
    };
    this.submitting = true;
    this.auth.login(email, password).subscribe({
      next: () => {
        this.submitting = false;
        const returnUrl =
          this.route.snapshot.queryParamMap.get('returnUrl') || '/dashboard';
        void this.router.navigateByUrl(returnUrl);
      },
      error: (err) => {
        this.submitting = false;
        const body = err?.error;
        const msg =
          body?.error?.message ||
          body?.message ||
          (typeof body === 'string' ? body : null) ||
          'Sign in failed';
        this.errorMessage = Array.isArray(msg) ? msg.join(', ') : String(msg);
      },
    });
  }
}
