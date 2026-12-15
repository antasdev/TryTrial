import { apiBaseUrl, apiClient, normalizeApiError } from './api';
import type {
  ApiSuccessEnvelope,
  CurrentUserResult,
  ForgotPasswordRequestPayload,
  ForgotPasswordResult,
  LoginRequestPayload,
  LoginResult,
  LogoutResult,
  RefreshResult,
  RegisterRequestPayload,
  RegisterUserResult,
  ResendOtpRequestPayload,
  ResendOtpResult,
  ResetPasswordRequestPayload,
  ResetPasswordResult,
  VerificationStatusRequestPayload,
  VerificationStatusResult,
  VerifyEmailRequestPayload,
  VerifyEmailResult,
} from '../types/auth.types';

export const authService = {
  async register(payload: RegisterRequestPayload): Promise<RegisterUserResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<RegisterUserResult>
      >('/auth/register', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async verifyEmail(
    payload: VerifyEmailRequestPayload,
  ): Promise<VerifyEmailResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<VerifyEmailResult>
      >('/auth/verify-email', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async resendOtp(payload: ResendOtpRequestPayload): Promise<ResendOtpResult> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ResendOtpResult>>(
        '/auth/resend-otp',
        payload,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getVerificationStatus(
    payload: VerificationStatusRequestPayload,
  ): Promise<VerificationStatusResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<VerificationStatusResult>
      >('/auth/verification-status', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async login(payload: LoginRequestPayload): Promise<LoginResult> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<LoginResult>>(
        '/auth/login',
        payload,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async refresh(): Promise<RefreshResult> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<RefreshResult>>(
        '/auth/refresh',
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async logout(): Promise<LogoutResult> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<LogoutResult>>(
        '/auth/logout',
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getCurrentUser(): Promise<CurrentUserResult> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<CurrentUserResult>
      >('/auth/me');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async forgotPassword(
    payload: ForgotPasswordRequestPayload,
  ): Promise<ForgotPasswordResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ForgotPasswordResult>
      >('/auth/forgot-password', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async resetPassword(
    payload: ResetPasswordRequestPayload,
  ): Promise<ResetPasswordResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ResetPasswordResult>
      >('/auth/reset-password', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  buildGoogleAuthUrl(redirectPath?: string): string {
    const normalizedBase = apiBaseUrl.replace(/\/$/, '');
    const basePath = `${normalizedBase}/auth/google`;

    if (
      redirectPath &&
      redirectPath.startsWith('/') &&
      !redirectPath.startsWith('//')
    ) {
      return `${basePath}?redirect=${encodeURIComponent(redirectPath)}`;
    }

    return basePath;
  },

  startGoogleAuth(redirectPath?: string): void {
    if (typeof window === 'undefined') {
      return;
    }
    window.location.assign(authService.buildGoogleAuthUrl(redirectPath));
  },
};

const GOOGLE_OAUTH_ERROR_MESSAGES: Record<string, string> = {
  GOOGLE_EMAIL_NOT_VERIFIED:
    'Your Google email address is not verified. Verify your email with Google and try again.',
  GOOGLE_STATE_INVALID:
    'Google sign-in expired or could not be verified. Please try again.',
  GOOGLE_ID_TOKEN_INVALID:
    'Google identity verification failed. Please try signing in again.',
  GOOGLE_IDENTITY_ALREADY_LINKED:
    'This Google account is already linked to a different TryTrial account.',
  ACCOUNT_SUSPENDED:
    'Your TryTrial account has been suspended. Please contact support.',
  ACCOUNT_INACTIVE:
    'Your TryTrial account is inactive. Please contact support.',
  ACCOUNT_ERASURE_PENDING:
    'This account has a pending deletion request during the 30-day grace period.',
  GOOGLE_AUTH_FAILED:
    'Google sign-in could not be completed. Please try again.',
};

export function mapGoogleOAuthErrorMessage(
  errorCode: string | null | undefined,
): string | null {
  if (!errorCode || !errorCode.trim()) {
    return null;
  }

  return (
    GOOGLE_OAUTH_ERROR_MESSAGES[errorCode.trim()] ??
    GOOGLE_OAUTH_ERROR_MESSAGES.GOOGLE_AUTH_FAILED
  );
}
