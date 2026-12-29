import { useCallback, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { LoginFormValues } from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import {
  authService,
  mapGoogleOAuthErrorMessage,
} from '../services/auth.service';
import { useAuthStore } from '../store/auth.store';
import type { ApiValidationIssue } from '../types/auth.types';
import type { AccountErasurePendingErrorDetails } from '../types/profile.types';

export interface LoginSubmitFeedback {
  bannerError: string | null;
  unverifiedEmail: string | null;
  fieldErrors: Partial<Record<keyof LoginFormValues, string>>;
}

function extractErasurePendingDetails(
  details: unknown,
): AccountErasurePendingErrorDetails | null {
  if (typeof details !== 'object' || details === null) {
    return null;
  }

  const record = details as Record<string, unknown>;
  if (
    typeof record.erasureRequestedAt !== 'string' ||
    typeof record.erasureScheduledAt !== 'string'
  ) {
    return null;
  }

  return {
    erasureRequestedAt: record.erasureRequestedAt,
    erasureScheduledAt: record.erasureScheduledAt,
    ...(typeof record.erasureActionToken === 'string' &&
    record.erasureActionToken.trim().length > 0
      ? { erasureActionToken: record.erasureActionToken.trim() }
      : {}),
  };
}

interface RedirectLocationState {
  from?: {
    pathname?: string;
    search?: string;
  };
}

function extractValidationDetails(details: unknown): ApiValidationIssue[] {
  if (!Array.isArray(details)) return [];
  return details.filter(
    (item): item is ApiValidationIssue =>
      typeof item === 'object' &&
      item !== null &&
      'field' in item &&
      'message' in item &&
      typeof item.field === 'string' &&
      typeof item.message === 'string',
  );
}

export function useLoginFlow() {
  const navigate = useNavigate();
  const location = useLocation();

  const {
    currentUser,
    isAuthenticated,
    isRestoringSession,
    setAuthenticatedSession,
    setCurrentUserProfile,
    setPendingRecoveryEmail,
    setErasureSessionFromLoginError,
    clearErasureSession,
    clearAuthSession,
    resetRegistrationFlow,
  } = useAuthStore();

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isRefreshingProfile, setIsRefreshingProfile] = useState(false);

  const loginInFlightRef = useRef(false);
  const logoutInFlightRef = useRef(false);

  const getPostLoginDestination = useCallback((): string => {
    const state = (location.state as RedirectLocationState | null) ?? null;
    const targetPath = state?.from?.pathname;
    if (
      targetPath &&
      targetPath !== '/login' &&
      targetPath !== '/register' &&
      targetPath !== '/verify-email' &&
      targetPath !== '/forgot-password' &&
      targetPath !== '/reset-password' &&
      targetPath !== '/account-erasure' &&
      targetPath !== '/auth/google/callback'
    ) {
      return `${targetPath}${state?.from?.search ?? ''}`;
    }
    return '/passport';
  }, [location.state]);

  const submitLogin = useCallback(
    async (values: LoginFormValues): Promise<LoginSubmitFeedback> => {
      if (loginInFlightRef.current) {
        return { bannerError: null, unverifiedEmail: null, fieldErrors: {} };
      }

      loginInFlightRef.current = true;
      setIsLoggingIn(true);
      const normalizedEmail = values.email.trim().toLowerCase();

      try {
        const result = await authService.login({
          email: normalizedEmail,
          password: values.password,
        });

        resetRegistrationFlow();
        setAuthenticatedSession(result);
        navigate(getPostLoginDestination(), { replace: true });

        return { bannerError: null, unverifiedEmail: null, fieldErrors: {} };
      } catch (error: unknown) {
        const apiError =
          error instanceof ApiServiceError
            ? error
            : new ApiServiceError({
                statusCode: null,
                code: 'UNKNOWN_ERROR',
                message: 'Unable to sign in right now. Please try again.',
                isNetworkError: false,
              });

        const fieldErrors: Partial<Record<keyof LoginFormValues, string>> = {};

        if (apiError.code === 'ACCOUNT_NOT_VERIFIED') {
          return {
            bannerError: apiError.message,
            unverifiedEmail: normalizedEmail,
            fieldErrors,
          };
        }

        if (apiError.code === 'ACCOUNT_ERASURE_PENDING') {
          const erasureDetails = extractErasurePendingDetails(apiError.details);
          if (erasureDetails) {
            setErasureSessionFromLoginError(erasureDetails);
          } else {
            setErasureSessionFromLoginError({
              erasureRequestedAt: '',
              erasureScheduledAt: '',
            });
          }
          navigate('/account-erasure', { replace: true });
          return { bannerError: null, unverifiedEmail: null, fieldErrors };
        }

        if (apiError.code === 'VALIDATION_ERROR') {
          const issues = extractValidationDetails(apiError.details);
          for (const issue of issues) {
            if (issue.field === 'email' || issue.field === 'password') {
              fieldErrors[issue.field] = issue.message;
            }
          }
          return {
            bannerError:
              issues[0]?.message ?? 'Please review your email and password.',
            unverifiedEmail: null,
            fieldErrors,
          };
        }

        return {
          bannerError: apiError.message,
          unverifiedEmail: null,
          fieldErrors,
        };
      } finally {
        loginInFlightRef.current = false;
        setIsLoggingIn(false);
      }
    },
    [
      getPostLoginDestination,
      navigate,
      resetRegistrationFlow,
      setAuthenticatedSession,
      setErasureSessionFromLoginError,
    ],
  );

  const proceedToEmailVerification = useCallback(
    (email: string) => {
      setPendingRecoveryEmail(email);
      navigate('/verify-email');
    },
    [navigate, setPendingRecoveryEmail],
  );

  const refreshProfile = useCallback(async (): Promise<string | null> => {
    setIsRefreshingProfile(true);
    try {
      const profile = await authService.getCurrentUser();
      setCurrentUserProfile(profile);
      return null;
    } catch (error: unknown) {
      if (error instanceof ApiServiceError) {
        return error.message;
      }
      return 'Unable to load account details.';
    } finally {
      setIsRefreshingProfile(false);
    }
  }, [setCurrentUserProfile]);

  const logout = useCallback(async (): Promise<void> => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    setIsLoggingOut(true);

    try {
      await authService.logout();
    } catch {
      // Clear local session even if server cookie/session was already invalidated
    } finally {
      clearErasureSession();
      clearAuthSession();
      logoutInFlightRef.current = false;
      setIsLoggingOut(false);
      navigate('/login', { replace: true });
    }
  }, [clearAuthSession, clearErasureSession, navigate]);

  const startGoogleAuth = useCallback((redirectPath?: string): void => {
    authService.startGoogleAuth(redirectPath);
  }, []);

  return {
    currentUser,
    isAuthenticated,
    isRestoringSession,
    isLoggingIn,
    isLoggingOut,
    isRefreshingProfile,
    submitLogin,
    proceedToEmailVerification,
    startGoogleAuth,
    resolveOAuthErrorMessage: mapGoogleOAuthErrorMessage,
    refreshProfile,
    logout,
  };
}
