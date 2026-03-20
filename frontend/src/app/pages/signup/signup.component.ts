import { Component } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-signup',
  templateUrl: './signup.component.html',
  styleUrls: ['./signup.component.scss'],
})
export class SignupComponent {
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
    private router: Router
  ) {}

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
    this.auth.signup(email, password).subscribe({
      next: () => {
        this.submitting = false;
        void this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.submitting = false;
        const body = err?.error;
        const msg =
          body?.error?.message ||
          body?.message ||
          (typeof body === 'string' ? body : null) ||
          'Could not create account';
        this.errorMessage = Array.isArray(msg) ? msg.join(', ') : String(msg);
      },
    });
  }
}
