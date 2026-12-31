import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthPage } from './AuthPage';
import type { AuthUser } from './authApi';

const sampleUser: AuthUser = {
  id: 'user-123',
  email: 'alice@example.com',
  name: 'Alice Tester',
  avatarUrl: null,
  githubConnected: false,
  createdAt: '2026-12-31T10:00:00.000Z',
};

describe('AuthPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('LoginPage states', () => {
    it('renders empty state initially and shows validation error on empty submit', () => {
      render(
        <AuthPage
          mode="login"
          onModeChange={vi.fn()}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      const page = screen.getByTestId('login-page');
      expect(page).toHaveAttribute('data-form-state', 'empty');
      expect(screen.getByTestId('login-email-input')).toHaveValue('');
      expect(screen.getByTestId('login-password-input')).toHaveValue('');

      fireEvent.click(screen.getByTestId('login-submit'));

      expect(page).toHaveAttribute('data-form-state', 'error');
      expect(screen.getByTestId('login-email-error')).toHaveTextContent('Email is required');
      expect(screen.getByTestId('login-password-error')).toHaveTextContent('Password is required');
    });

    it('transitions to filled state and toggles password visibility', () => {
      render(
        <AuthPage
          mode="login"
          onModeChange={vi.fn()}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      const emailInput = screen.getByTestId('login-email-input');
      const passwordInput = screen.getByTestId('login-password-input');
      fireEvent.change(emailInput, { target: { value: 'alice@example.com' } });
      fireEvent.change(passwordInput, { target: { value: 'Secret123' } });

      expect(screen.getByTestId('login-page')).toHaveAttribute('data-form-state', 'filled');
      expect(passwordInput).toHaveAttribute('type', 'password');

      fireEvent.click(screen.getByTestId('toggle-password-visibility'));
      expect(passwordInput).toHaveAttribute('type', 'text');
    });

    it('shows loading state during request and calls onSuccess on 200', async () => {
      let resolveFetch!: (value: Response) => void;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );
      const onSuccess = vi.fn();

      render(
        <AuthPage
          mode="login"
          onModeChange={vi.fn()}
          onSuccess={onSuccess}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.change(screen.getByTestId('login-email-input'), {
        target: { value: 'alice@example.com' },
      });
      fireEvent.change(screen.getByTestId('login-password-input'), {
        target: { value: 'Secret123' },
      });
      fireEvent.click(screen.getByTestId('login-submit'));

      expect(screen.getByTestId('login-page')).toHaveAttribute('data-form-state', 'loading');
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('Signing in...');
      expect(screen.getByTestId('login-submit')).toBeDisabled();

      resolveFetch(
        new Response(
          JSON.stringify({
            sessionToken: 'tok-abc',
            expiresAt: '2027-01-07T10:00:00.000Z',
            user: sampleUser,
          }),
          { status: 200 },
        ),
      );

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith(sampleUser);
      });
    });

    it('shows error banner on 401 invalid credentials and network errors', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Invalid email or password' }), { status: 401 }),
        )
        .mockRejectedValueOnce(new Error('Network unavailable'));

      render(
        <AuthPage
          mode="login"
          onModeChange={vi.fn()}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.change(screen.getByTestId('login-email-input'), {
        target: { value: 'alice@example.com' },
      });
      fireEvent.change(screen.getByTestId('login-password-input'), {
        target: { value: 'WrongPass1' },
      });
      fireEvent.click(screen.getByTestId('login-submit'));

      await waitFor(() => {
        expect(screen.getByTestId('auth-error')).toHaveTextContent('Invalid email or password');
        expect(screen.getByTestId('login-page')).toHaveAttribute('data-form-state', 'error');
      });

      fireEvent.click(screen.getByTestId('login-submit'));

      await waitFor(() => {
        expect(screen.getByTestId('auth-error')).toHaveTextContent('Network unavailable');
      });
    });
  });

  describe('RegisterPage states', () => {
    it('renders empty state, enforces password checklist, and displays validation errors', () => {
      render(
        <AuthPage
          mode="register"
          onModeChange={vi.fn()}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      const page = screen.getByTestId('register-page');
      expect(page).toHaveAttribute('data-form-state', 'empty');

      fireEvent.change(screen.getByTestId('register-password-input'), {
        target: { value: 'abc' },
      });
      const rules = screen.getByTestId('password-rules').querySelectorAll('li');
      expect(rules[0]).toHaveAttribute('data-met', 'false');
      expect(rules[1]).toHaveAttribute('data-met', 'true');
      expect(rules[2]).toHaveAttribute('data-met', 'false');

      fireEvent.click(screen.getByTestId('register-submit'));

      expect(page).toHaveAttribute('data-form-state', 'error');
      expect(screen.getByTestId('register-name-error')).toHaveTextContent('Full name is required');
      expect(screen.getByTestId('register-email-error')).toHaveTextContent('Email is required');
      expect(screen.getByTestId('register-password-error')).toBeInTheDocument();
    });

    it('shows filled state, loading state, and calls onSuccess on 201', async () => {
      let resolveFetch!: (value: Response) => void;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );
      const onSuccess = vi.fn();

      render(
        <AuthPage
          mode="register"
          onModeChange={vi.fn()}
          onSuccess={onSuccess}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.change(screen.getByTestId('register-name-input'), {
        target: { value: 'Alice Tester' },
      });
      fireEvent.change(screen.getByTestId('register-email-input'), {
        target: { value: 'alice@example.com' },
      });
      fireEvent.change(screen.getByTestId('register-password-input'), {
        target: { value: 'StrongPass1' },
      });

      expect(screen.getByTestId('register-page')).toHaveAttribute('data-form-state', 'filled');
      fireEvent.click(screen.getByTestId('register-submit'));

      expect(screen.getByTestId('register-page')).toHaveAttribute('data-form-state', 'loading');
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('Creating account...');

      resolveFetch(
        new Response(
          JSON.stringify({
            userId: sampleUser.id,
            email: sampleUser.email,
            name: sampleUser.name,
            sessionToken: 'tok-xyz',
            expiresAt: '2027-01-07T10:00:00.000Z',
            user: sampleUser,
          }),
          { status: 201 },
        ),
      );

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledWith(sampleUser);
      });
    });

    it('displays duplicate email error on 409 conflict', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: 'An account with this email already exists' }),
          { status: 409 },
        ),
      );

      render(
        <AuthPage
          mode="register"
          onModeChange={vi.fn()}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.change(screen.getByTestId('register-name-input'), {
        target: { value: 'Alice Tester' },
      });
      fireEvent.change(screen.getByTestId('register-email-input'), {
        target: { value: 'alice@example.com' },
      });
      fireEvent.change(screen.getByTestId('register-password-input'), {
        target: { value: 'StrongPass1' },
      });
      fireEvent.click(screen.getByTestId('register-submit'));

      await waitFor(() => {
        expect(screen.getByTestId('auth-error')).toHaveTextContent(
          'An account with this email already exists',
        );
      });
    });

    it('switches between login and register via links and tabs', () => {
      const onModeChange = vi.fn();
      render(
        <AuthPage
          mode="login"
          onModeChange={onModeChange}
          onSuccess={vi.fn()}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByTestId('switch-to-register'));
      expect(onModeChange).toHaveBeenCalledWith('register');

      fireEvent.click(screen.getByTestId('auth-tab-register'));
      expect(onModeChange).toHaveBeenCalledTimes(2);
    });
  });
});
