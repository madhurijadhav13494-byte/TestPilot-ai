import { useState, type FormEvent } from 'react';
import { AuthApiError, registerUser, type AuthUser } from './authApi';
import {
  getPasswordRules,
  validateRegisterInput,
  type RegisterFieldErrors,
} from './authValidation';

export interface RegisterPageProps {
  onSuccess: (user: AuthUser) => void;
  onNavigateLogin: () => void;
  onNavigateHome: () => void;
}

export function RegisterPage({ onSuccess, onNavigateLogin, onNavigateHome }: RegisterPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const passwordRules = getPasswordRules(password);
  const isFilled = name.trim().length > 0 && email.trim().length > 0 && password.length > 0;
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

    const errors = validateRegisterInput(name, email, password);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsLoading(true);
    try {
      const response = await registerUser({
        name: name.trim(),
        email: email.trim(),
        password,
      });
      onSuccess(response.user);
    } catch (err: unknown) {
      if (err instanceof AuthApiError) {
        setFormError(err.message);
      } else if (err instanceof Error) {
        setFormError(err.message || 'Unable to connect to the server. Please try again.');
      } else {
        setFormError('Unable to create your account. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      className="auth-card"
      data-testid="register-page"
      data-form-state={formState}
      aria-labelledby="register-heading"
    >
      <div className="auth-card-header">
        <span className="badge">Create Account</span>
        <h2 id="register-heading" className="auth-title">
          Get started with TesyPilot AI
        </h2>
        <p className="auth-subtitle">
          Create your account to set up tenant-isolated quality engineering workspaces.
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
          Creating account...
        </div>
      )}

      <form
        className="auth-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        aria-busy={isLoading}
      >
        <div className="auth-field">
          <label htmlFor="register-name" className="auth-label">
            Full name
          </label>
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            className={fieldErrors.name ? 'auth-input auth-input--error' : 'auth-input'}
            placeholder="Alex Rivera"
            value={name}
            disabled={isLoading}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? 'register-name-error' : undefined}
            data-testid="register-name-input"
            onChange={(event) => {
              setName(event.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
              if (formError) {
                setFormError(null);
              }
            }}
          />
          {fieldErrors.name && (
            <p
              id="register-name-error"
              className="auth-field-error"
              data-testid="register-name-error"
            >
              {fieldErrors.name}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="register-email" className="auth-label">
            Work email
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            className={fieldErrors.email ? 'auth-input auth-input--error' : 'auth-input'}
            placeholder="you@company.com"
            value={email}
            disabled={isLoading}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
            data-testid="register-email-input"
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
            <p
              id="register-email-error"
              className="auth-field-error"
              data-testid="register-email-error"
            >
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="auth-field">
          <div className="auth-label-row">
            <label htmlFor="register-password" className="auth-label">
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
            id="register-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            className={fieldErrors.password ? 'auth-input auth-input--error' : 'auth-input'}
            placeholder="Create a strong password"
            value={password}
            disabled={isLoading}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby="register-password-rules"
            data-testid="register-password-input"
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
              id="register-password-error"
              className="auth-field-error"
              data-testid="register-password-error"
            >
              {fieldErrors.password}
            </p>
          )}
          <ul
            id="register-password-rules"
            className="auth-password-rules"
            aria-label="Password requirements"
            data-testid="password-rules"
          >
            {passwordRules.map((rule) => (
              <li
                key={rule.id}
                className={
                  rule.met
                    ? 'auth-password-rule auth-password-rule--met'
                    : 'auth-password-rule'
                }
                data-met={rule.met}
              >
                <span aria-hidden="true">{rule.met ? '✓' : '○'}</span> {rule.label}
              </li>
            ))}
          </ul>
        </div>

        <button
          type="submit"
          className="auth-submit"
          disabled={isLoading}
          data-testid="register-submit"
        >
          {isLoading ? 'Creating account...' : 'Create account'}
        </button>

        <a
          href="/api/v1/auth/github?redirect=/organizations"
          className="cta-button cta-button--secondary auth-github-button"
          data-testid="github-oauth-register"
        >
          Continue with GitHub
        </a>
      </form>

      <div className="auth-footer">
        <p className="auth-footer-text">
          Already have an account?{' '}
          <a
            href="/login"
            className="auth-link"
            data-testid="switch-to-login"
            onClick={(event) => {
              event.preventDefault();
              onNavigateLogin();
            }}
          >
            Sign in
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
