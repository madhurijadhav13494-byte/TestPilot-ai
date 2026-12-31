import { useState, type FormEvent } from 'react';
import { AuthApiError, loginUser, type AuthUser } from './authApi';
import { validateLoginInput, type LoginFieldErrors } from './authValidation';

export interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
  onNavigateRegister: () => void;
  onNavigateHome: () => void;
}

export function LoginPage({ onSuccess, onNavigateRegister, onNavigateHome }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isFilled = email.trim().length > 0 && password.length > 0;
  const formState = isLoading
    ? 'loading'
    : formError || Object.keys(fieldErrors).length > 0
      ? 'error'
      : isFilled
        ? 'filled'
        : 'empty';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const errors = validateLoginInput(email, password);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsLoading(true);
    try {
      const response = await loginUser({ email: email.trim(), password });
      onSuccess(response.user);
    } catch (err: unknown) {
      if (err instanceof AuthApiError) {
        setFormError(err.message);
      } else if (err instanceof Error) {
        setFormError(err.message || 'Unable to connect to the server. Please try again.');
      } else {
        setFormError('Unable to sign in. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      className="auth-card"
      data-testid="login-page"
      data-form-state={formState}
      aria-labelledby="login-heading"
    >
      <div className="auth-card-header">
        <span className="badge">Secure Session</span>
        <h2 id="login-heading" className="auth-title">
          Sign in to your account
        </h2>
        <p className="auth-subtitle">
          Access your organizations, repositories, and autonomous test workflows.
        </p>
      </div>

      {formError && (
        <div className="auth-alert auth-alert--error" role="alert" data-testid="auth-error">
          {formError}
        </div>
      )}

      {isLoading && (
        <div className="auth-alert auth-alert--loading" role="status" data-testid="auth-loading">
          <span className="auth-spinner" aria-hidden="true" />
          Signing in...
        </div>
      )}

      <form
        className="auth-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        aria-busy={isLoading}
      >
        <div className="auth-field">
          <label htmlFor="login-email" className="auth-label">
            Work email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            className={fieldErrors.email ? 'auth-input auth-input--error' : 'auth-input'}
            placeholder="you@company.com"
            value={email}
            disabled={isLoading}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
            data-testid="login-email-input"
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
              if (formError) {
                setFormError(null);
              }
            }}
          />
          {fieldErrors.email && (
            <p id="login-email-error" className="auth-field-error" data-testid="login-email-error">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="auth-field">
          <div className="auth-label-row">
            <label htmlFor="login-password" className="auth-label">
              Password
            </label>
            <button
              type="button"
              className="auth-inline-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={isLoading}
              aria-pressed={showPassword}
              data-testid="toggle-password-visibility"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <input
            id="login-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            className={fieldErrors.password ? 'auth-input auth-input--error' : 'auth-input'}
            placeholder="Enter your password"
            value={password}
            disabled={isLoading}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
            data-testid="login-password-input"
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }
              if (formError) {
                setFormError(null);
              }
            }}
          />
          {fieldErrors.password && (
            <p
              id="login-password-error"
              className="auth-field-error"
              data-testid="login-password-error"
            >
              {fieldErrors.password}
            </p>
          )}
        </div>

        <button
          type="submit"
          className="auth-submit"
          disabled={isLoading}
          data-testid="login-submit"
        >
          {isLoading ? 'Signing in...' : 'Sign in'}
        </button>

        <a
          href="/api/v1/auth/github?redirect=/organizations"
          className="cta-button cta-button--secondary auth-github-button"
          data-testid="github-oauth-login"
        >
          Continue with GitHub
        </a>
      </form>

      <div className="auth-footer">
        <p className="auth-footer-text">
          New to TesyPilot AI?{' '}
          <a
            href="/register"
            className="auth-link"
            data-testid="switch-to-register"
            onClick={(event) => {
              event.preventDefault();
              onNavigateRegister();
            }}
          >
            Create an account
          </a>
        </p>
        <a
          href="/"
          className="auth-link auth-link--subtle"
          data-testid="auth-back-home"
          onClick={(event) => {
            event.preventDefault();
            onNavigateHome();
          }}
        >
          Back to Overview
        </a>
      </div>
    </section>
  );
}
