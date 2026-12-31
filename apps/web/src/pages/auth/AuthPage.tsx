import type { AuthUser } from './authApi';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

export type AuthMode = 'login' | 'register';

export interface AuthPageProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onSuccess: (user: AuthUser) => void;
  onNavigateHome: () => void;
}

export function AuthPage({ mode, onModeChange, onSuccess, onNavigateHome }: AuthPageProps) {
  return (
    <div className="auth-page" data-testid="auth-page">
      <div className="auth-mode-tabs" role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={mode === 'login' ? 'auth-mode-tab auth-mode-tab--active' : 'auth-mode-tab'}
          data-testid="auth-tab-login"
          onClick={() => onModeChange('login')}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={mode === 'register' ? 'auth-mode-tab auth-mode-tab--active' : 'auth-mode-tab'}
          data-testid="auth-tab-register"
          onClick={() => onModeChange('register')}
        >
          Create account
        </button>
      </div>

      {mode === 'login' ? (
        <LoginPage
          onSuccess={onSuccess}
          onNavigateRegister={() => onModeChange('register')}
          onNavigateHome={onNavigateHome}
        />
      ) : (
        <RegisterPage
          onSuccess={onSuccess}
          onNavigateLogin={() => onModeChange('login')}
          onNavigateHome={onNavigateHome}
        />
      )}
    </div>
  );
}
