import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { ApiServiceError } from './services/api';
import { authService } from './services/auth.service';
import { useAuthStore } from './store/auth.store';

describe('TryTrial Reset Password Route & URL Fragment Security', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.getState().clearAuthSession();
    useAuthStore.setState({
      splashCompleted: true,
      sessionInitialized: true,
      isRestoringSession: false,
      isAuthenticated: false,
    });
    window.history.replaceState(null, '', '/reset-password');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('extracts fragment token into component state, removes it from browser URL via history.replaceState, and submits without confirmPassword or auto-login', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      '/reset-password#token=secret_fragment_token_123456',
    );
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    const resetSpy = vi.spyOn(authService, 'resetPassword').mockResolvedValue({
      passwordReset: true,
      message:
        'Your password has been reset. Please sign in with your new password.',
    });

    render(
      <StrictMode>
        <MemoryRouter
          initialEntries={[
            '/reset-password#token=secret_fragment_token_123456',
          ]}
        >
          <AppRoutes />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/reset-password');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('');

    const newPasswordInput = screen.getByLabelText(/^new password/i);
    const confirmInput = screen.getByLabelText(/^confirm password/i);

    // Password visibility toggle works independently
    await user.click(
      screen.getByRole('button', { name: /^show new password$/i }),
    );
    expect(newPasswordInput).toHaveAttribute('type', 'text');
    expect(confirmInput).toHaveAttribute('type', 'password');

    await user.type(newPasswordInput, 'NewStrong!123');
    await user.type(confirmInput, 'NewStrong!123');

    await user.click(screen.getByRole('button', { name: /reset password/i }));

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledTimes(1);
    });

    const submitted = resetSpy.mock.calls[0]?.[0];
    expect(submitted).toEqual({
      token: 'secret_fragment_token_123456',
      newPassword: 'NewStrong!123',
    });
    expect('confirmPassword' in submitted).toBe(false);

    expect(
      await screen.findByText(/your password has been reset/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /continue to sign in/i }),
    ).toHaveAttribute('href', '/login');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(localStorage.length).toBe(0);
    const persistedJson = JSON.stringify({ ...localStorage, ...sessionStorage });
    expect(persistedJson).not.toContain('secret_fragment_token_123456');
    expect(persistedJson).not.toContain('NewStrong!123');
  });

  it('validates weak passwords and confirm password mismatch without calling backend API', async () => {
    const user = userEvent.setup();
    const resetSpy = vi.spyOn(authService, 'resetPassword');

    render(
      <MemoryRouter
        initialEntries={['/reset-password#token=valid_opaque_token_123456']}
      >
        <AppRoutes />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/^new password/i), 'weak');
    await user.type(screen.getByLabelText(/^confirm password/i), 'different');
    await user.click(screen.getByRole('button', { name: /reset password/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/password must be at least 8 characters long\./i),
      ).toBeInTheDocument();
      expect(screen.getByText(/passwords do not match\./i)).toBeInTheDocument();
    });
    expect(resetSpy).not.toHaveBeenCalled();
  });

  it('shows loading state, prevents duplicate submission, and handles expired/invalid token & validation errors', async () => {
    const user = userEvent.setup();
    let rejectExpired!: (reason?: unknown) => void;

    const resetSpy = vi
      .spyOn(authService, 'resetPassword')
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectExpired = reject;
          }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: [
            {
              field: 'newPassword',
              message: 'Password must contain at least one special character.',
            },
          ],
          isNetworkError: false,
        }),
      );

    render(
      <MemoryRouter
        initialEntries={['/reset-password#token=expired_opaque_token_123456']}
      >
        <AppRoutes />
      </MemoryRouter>,
    );

    const newPwd = screen.getByLabelText(/^new password/i);
    const confirmPwd = screen.getByLabelText(/^confirm password/i);
    await user.type(newPwd, 'ValidStrong!123');
    await user.type(confirmPwd, 'ValidStrong!123');

    const submitBtn = screen.getByRole('button', { name: /reset password/i });
    await user.click(submitBtn);
    await user.click(submitBtn);

    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(newPwd).toBeDisabled();
    expect(confirmPwd).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /updating password/i }),
    ).toBeDisabled();

    rejectExpired(
      new ApiServiceError({
        statusCode: 400,
        code: 'PASSWORD_RESET_TOKEN_INVALID',
        message: 'Password reset token is invalid or has expired.',
        isNetworkError: false,
      }),
    );

    expect(
      await screen.findByText(/password reset token is invalid or has expired\./i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /request a new password reset link/i }),
    ).toHaveAttribute('href', '/forgot-password');

    await user.click(screen.getByRole('button', { name: /reset password/i }));
    expect(
      await screen.findByText(
        /password must contain at least one special character\./i,
      ),
    ).toBeInTheDocument();
    expect(resetSpy).toHaveBeenCalledTimes(2);
  });

  it('does not accept reset tokens passed via query string and offers /forgot-password recovery', () => {
    window.history.replaceState(
      null,
      '',
      '/reset-password?token=query_token_should_not_work',
    );

    render(
      <MemoryRouter
        initialEntries={['/reset-password?token=query_token_should_not_work']}
      >
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(window.location.search).toBe('');
    expect(
      screen.getByText(/reset link is missing or has expired/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /request new reset link/i }),
    ).toHaveAttribute('href', '/forgot-password');
  });
});
