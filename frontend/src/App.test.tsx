import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { SplashScreen } from './components/splash/SplashScreen';
import { maskEmail } from './schemas/auth.schemas';
import { ApiServiceError, apiClient, normalizeApiError } from './services/api';
import { authService } from './services/auth.service';
import { useAuthStore } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';

describe('TryTrial Splash, Registration & Email Verification', () => {
  beforeEach(() => {
    sessionStorage.clear();
    useAuthStore.getState().resetRegistrationFlow();
    useAuthStore.setState({ splashCompleted: true, isAuthenticated: false });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('plays the splash animation for ~2.5s and completes without Gemini branding', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    render(<SplashScreen onComplete={onComplete} />);

    const status = screen.getByRole('status', { name: /loading trytrial/i });
    expect(status).toBeInTheDocument();
    expect(status.textContent).not.toMatch(/gemini/i);

    act(() => {
      vi.advanceTimersByTime(2300);
    });
    expect(onComplete).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('masks email addresses cleanly for verification UI', () => {
    expect(maskEmail('rahul.sharma@gmail.com')).toBe('ra*****a@gmail.com');
    expect(maskEmail('ab@example.com')).toBe('a*@example.com');
    expect(maskEmail('abcd@example.com')).toBe('ab**@example.com');
  });

  it('renders Confirm Password below Password with independent toggle and clears mismatch when fixed', async () => {
    const user = userEvent.setup();
    const registerSpy = vi.spyOn(authService, 'register');

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/^confirm password$/i);

    await user.click(screen.getByRole('button', { name: /^show password$/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(confirmInput).toHaveAttribute('type', 'password');

    await user.click(
      screen.getByRole('button', { name: /^show confirm password$/i }),
    );
    expect(confirmInput).toHaveAttribute('type', 'text');

    await user.type(screen.getByLabelText(/user name/i), 'rahul_striker9');
    await user.type(screen.getByLabelText(/display name/i), 'Rahul Sharma');
    await user.type(
      screen.getByLabelText(/email address/i),
      'rahul.sharma@gmail.com',
    );
    await user.type(screen.getByLabelText(/date of birth/i), '2004-05-18');
    await user.type(passwordInput, 'Athletic_Pro2026#');
    await user.type(confirmInput, 'Mismatch_2026#');
    await user.click(
      screen.getByLabelText(/agree to trytrial terms of service/i),
    );

    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText(/passwords do not match\./i)).toBeInTheDocument();
    });
    expect(registerSpy).not.toHaveBeenCalled();

    await user.clear(confirmInput);
    await user.type(confirmInput, 'Athletic_Pro2026#');

    await waitFor(() => {
      expect(
        screen.queryByText(/passwords do not match\./i),
      ).not.toBeInTheDocument();
    });
  }, 15_000);

  it('submits registration, checks verification-status once in StrictMode, verifies OTP, and navigates to login', async () => {
    const user = userEvent.setup();

    const registerSpy = vi.spyOn(authService, 'register').mockResolvedValue({
      userId: 'user-123',
      email: 'rahul.sharma@gmail.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: 'opaque_token_1234567890',
      verificationTokenExpiresInSeconds: 600,
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });

    const statusSpy = vi
      .spyOn(authService, 'getVerificationStatus')
      .mockResolvedValue({
        status: ACCOUNT_STATUS.PENDING_VERIFICATION,
        isVerified: false,
        emailVerifiedAt: null,
        resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      });

    const verifySpy = vi.spyOn(authService, 'verifyEmail').mockResolvedValue({
      userId: 'user-123',
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-14T10:00:00.000Z',
    });

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/register']}>
          <AppRoutes />
        </MemoryRouter>
      </StrictMode>,
    );

    await user.type(screen.getByLabelText(/user name/i), 'rahul_striker9');
    await user.type(screen.getByLabelText(/display name/i), 'Rahul Sharma');
    await user.type(
      screen.getByLabelText(/email address/i),
      'rahul.sharma@gmail.com',
    );
    await user.type(screen.getByLabelText(/date of birth/i), '2004-05-18');
    await user.type(screen.getByLabelText(/^password$/i), 'Athletic_Pro2026#');
    await user.type(
      screen.getByLabelText(/^confirm password$/i),
      'Athletic_Pro2026#',
    );
    await user.click(
      screen.getByLabelText(/agree to trytrial terms of service/i),
    );

    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledTimes(1);
    });
    expect(registerSpy.mock.calls[0]?.[0]).not.toHaveProperty(
      'confirmPassword',
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /verify your email/i }),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/ra\*{5}a@gmail\.com/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledTimes(1);
    });

    for (let i = 0; i < 6; i += 1) {
      await user.type(
        screen.getByLabelText(`OTP digit ${i + 1}`),
        String(i + 1),
      );
    }

    await user.click(screen.getByRole('button', { name: /^verify email$/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith({
        email: 'rahul.sharma@gmail.com',
        otp: '123456',
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /email verified & account active/i,
        }),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('link', { name: /proceed to login/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /player sign in/i }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/your email has been verified/i),
    ).toBeInTheDocument();
  }, 15_000);

  it('supports OTP paste, backspace, keyboard navigation, and rejects non-numeric input', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      pendingEmail: 'rahul.sharma@gmail.com',
      accountStatus: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: null,
      verificationTokenConsumed: true,
      otpSentOnRegister: true,
    });

    render(
      <MemoryRouter initialEntries={['/verify-email']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const digit0 = screen.getByLabelText('OTP digit 1') as HTMLInputElement;
    const digit1 = screen.getByLabelText('OTP digit 2') as HTMLInputElement;
    const digit5 = screen.getByLabelText('OTP digit 6') as HTMLInputElement;

    expect(
      screen.getByRole('group', { name: /6-digit verification code/i }),
    ).toBeInTheDocument();

    await user.type(digit0, 'a');
    expect(digit0.value).toBe('');

    await user.type(digit0, '4');
    expect(digit0.value).toBe('4');
    expect(digit1).toHaveFocus();

    await user.keyboard('{Backspace}');
    expect(digit0).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(digit1).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(digit0).toHaveFocus();
    await user.keyboard('{End}');
    expect(digit5).toHaveFocus();
    await user.keyboard('{Home}');
    expect(digit0).toHaveFocus();

    fireEvent.paste(digit0, {
      clipboardData: {
        getData: () => '98-76-54',
      },
    });

    expect((screen.getByLabelText('OTP digit 1') as HTMLInputElement).value).toBe('9');
    expect((screen.getByLabelText('OTP digit 2') as HTMLInputElement).value).toBe('8');
    expect((screen.getByLabelText('OTP digit 3') as HTMLInputElement).value).toBe('7');
    expect((screen.getByLabelText('OTP digit 4') as HTMLInputElement).value).toBe('6');
    expect((screen.getByLabelText('OTP digit 5') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('OTP digit 6') as HTMLInputElement).value).toBe('4');
  });

  it('handles resend success, resets OTP inputs, enforces cooldown, and allows resend after cooldown', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      pendingEmail: 'rahul.sharma@gmail.com',
      accountStatus: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: null,
      verificationTokenConsumed: true,
      otpSentOnRegister: true,
      otpExpiresAtMs: Date.now() - 1000,
      resendAvailableAtMs: null,
    });

    const resendSpy = vi
      .spyOn(authService, 'resendOtp')
      .mockResolvedValueOnce({
        otpSent: true,
        otpExpiresInSeconds: 600,
        resendCooldownSeconds: 2,
      })
      .mockResolvedValueOnce({
        otpSent: true,
        otpExpiresInSeconds: 600,
        resendCooldownSeconds: 60,
      });

    render(
      <MemoryRouter initialEntries={['/verify-email']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getByText(/code expired — resend below/i)).toBeInTheDocument();

    const digit0 = screen.getByLabelText('OTP digit 1') as HTMLInputElement;
    fireEvent.paste(digit0, {
      clipboardData: { getData: () => '111111' },
    });
    expect(digit0.value).toBe('1');

    await user.click(
      screen.getByRole('button', { name: /resend verification code/i }),
    );

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledTimes(1);
    });

    // OTP inputs are reset after successful resend
    expect(digit0.value).toBe('');
    expect(screen.getByRole('button', { name: /resend otp in/i })).toBeDisabled();

    // Wait 2.2s for short cooldown to finish
    await waitFor(
      () => {
        expect(
          screen.getByRole('button', { name: /resend verification code/i }),
        ).toBeEnabled();
      },
      { timeout: 3500 },
    );

    await user.click(
      screen.getByRole('button', { name: /resend verification code/i }),
    );

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('handles invalid/expired OTP, already verified, network errors, and prevents duplicate verify submissions', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      pendingEmail: 'rahul.sharma@gmail.com',
      accountStatus: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: null,
      verificationTokenConsumed: true,
      otpSentOnRegister: true,
    });

    let resolveFirstVerify!: (value: {
      userId: string;
      status: typeof ACCOUNT_STATUS.ACTIVE;
      emailVerifiedAt: string;
    }) => void;

    const verifySpy = vi
      .spyOn(authService, 'verifyEmail')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 400,
          code: 'OTP_INVALID_OR_EXPIRED',
          message: 'The verification code is invalid or has expired.',
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: null,
          code: 'NETWORK_ERROR',
          message:
            'Unable to reach the TryTrial server. Check your connection and ensure the backend is running.',
          isNetworkError: true,
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstVerify = resolve;
          }),
      );

    render(
      <MemoryRouter initialEntries={['/verify-email']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.paste(screen.getByLabelText('OTP digit 1'), {
      clipboardData: { getData: () => '000000' },
    });

    const verifyBtn = screen.getByRole('button', { name: /^verify email$/i });
    await user.click(verifyBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/the verification code is invalid or has expired\./i),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText('OTP digit 1')).toHaveAttribute(
      'aria-invalid',
      'true',
    );

    await user.click(verifyBtn);
    await waitFor(() => {
      expect(
        screen.getByText(/unable to reach the trytrial server/i),
      ).toBeInTheDocument();
    });

    // Rapid double-click should only trigger 1 in-flight request
    await user.click(verifyBtn);
    await user.click(verifyBtn);
    expect(verifySpy).toHaveBeenCalledTimes(3);

    await act(async () => {
      resolveFirstVerify({
        userId: 'user-123',
        status: ACCOUNT_STATUS.ACTIVE,
        emailVerifiedAt: '2026-12-14T10:00:00.000Z',
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /email verified & account active/i,
        }),
      ).toBeInTheDocument();
    });
  });

  it('handles already-verified accounts from verification-status and protects /passport route', async () => {
    vi.spyOn(authService, 'getVerificationStatus').mockResolvedValueOnce({
      status: ACCOUNT_STATUS.ACTIVE,
      isVerified: true,
      emailVerifiedAt: '2026-12-14T09:50:00.000Z',
      resendAvailableAt: null,
    });

    useAuthStore.setState({
      pendingEmail: 'rahul.sharma@gmail.com',
      accountStatus: ACCOUNT_STATUS.PENDING_VERIFICATION,
      verificationToken: 'valid_token_1234567890',
      verificationTokenConsumed: false,
      isAuthenticated: false,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/verify-email']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /email verified & account active/i,
        }),
      ).toBeInTheDocument();
    });

    unmount();

    // Unauthenticated users cannot access protected /passport route
    render(
      <MemoryRouter initialEntries={['/passport']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { name: /player sign in/i }),
    ).toBeInTheDocument();
  });

  it('normalizes Axios network and API envelope errors in authService', async () => {
    const networkAxiosError = new AxiosError(
      'Network Error',
      'ERR_NETWORK',
      undefined,
      {},
    );
    const normalizedNetwork = normalizeApiError(networkAxiosError);
    expect(normalizedNetwork.isNetworkError).toBe(true);
    expect(normalizedNetwork.code).toBe('NETWORK_ERROR');

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          otpSent: true,
          otpExpiresInSeconds: 600,
          resendCooldownSeconds: 60,
        },
        meta: { requestId: 'req-1', timestamp: new Date().toISOString() },
      },
    });

    const result = await authService.resendOtp({ email: 'player@test.com' });
    expect(postSpy).toHaveBeenCalledWith('/auth/resend-otp', {
      email: 'player@test.com',
    });
    expect(result.otpSent).toBe(true);

    const envelopeAxiosError = new AxiosError(
      'Conflict',
      'ERR_BAD_REQUEST',
      undefined,
      {},
      {
        status: 409,
        statusText: 'Conflict',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: 'ACCOUNT_ALREADY_VERIFIED',
            message: 'This account email address is already verified.',
          },
          meta: { requestId: 'req-2', timestamp: new Date().toISOString() },
        },
      },
    );
    const normalizedEnvelope = normalizeApiError(envelopeAxiosError);
    expect(normalizedEnvelope.statusCode).toBe(409);
    expect(normalizedEnvelope.code).toBe('ACCOUNT_ALREADY_VERIFIED');
  });
});
