import { useCallback, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  extractValidationDetails,
  resolveSafeAdminDestination,
  type LoginFormValues,
} from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import { authService } from '../services/auth.service';
import { useAuthStore } from '../store/auth.store';
import { USER_ROLE } from '../types/auth.types';
import { useLoginFlow } from './useLoginFlow';

export interface AdminLoginSubmitFeedback {
  bannerError: string | null;
  fieldErrors: Partial<Record<keyof LoginFormValues, string>>;
}

export const NON_ADMIN_LOGIN_ERROR =
  'This account does not have administrator access.';

export function useAdminLoginFlow() {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, isLoggingOut } = useLoginFlow();

  const {
    currentUser,
    isAuthenticated,
    isRestoringSession,
    setAuthenticatedSession,
    clearAuthSession,
    resetRegistrationFlow,
  } = useAuthStore();

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const loginInFlightRef = useRef(false);

  const getPostAdminLoginDestination = useCallback((): string => {
    return resolveSafeAdminDestination(location.state);
  }, [location.state]);

  const submitAdminLogin = useCallback(
    async (values: LoginFormValues): Promise<AdminLoginSubmitFeedback> => {
      if (loginInFlightRef.current) {
        return { bannerError: null, fieldErrors: {} };
      }

      loginInFlightRef.current = true;
      setIsLoggingIn(true);
      const normalizedEmail = values.email.trim().toLowerCase();

      try {
        const result = await authService.login({
          email: normalizedEmail,
          password: values.password,
        });

        if (result.user.role !== USER_ROLE.ADMIN) {
          // Reject non-admin login immediately: clear frontend auth state and revoke backend refresh session.
          clearAuthSession();
          try {
            await authService.logout();
          } catch {
            // Even if backend logout fails (e.g., CSRF/network), local session remains cleared.
          }
          clearAuthSession();

          return {
            bannerError: NON_ADMIN_LOGIN_ERROR,
            fieldErrors: {},
          };
        }

        resetRegistrationFlow();
        setAuthenticatedSession(result);
        navigate(getPostAdminLoginDestination(), { replace: true });

        return { bannerError: null, fieldErrors: {} };
      } catch (error: unknown) {
        const apiError =
          error instanceof ApiServiceError
            ? error
            : new ApiServiceError({
                statusCode: null,
                code: 'UNKNOWN_ERROR',
                message:
                  'Unable to sign in right now. Please try again shortly.',
                isNetworkError: false,
              });

        const fieldErrors: Partial<Record<keyof LoginFormValues, string>> = {};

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
            fieldErrors,
          };
        }

        return {
          bannerError: apiError.message,
          fieldErrors,
        };
      } finally {
        loginInFlightRef.current = false;
        setIsLoggingIn(false);
      }
    },
    [
      clearAuthSession,
      getPostAdminLoginDestination,
      navigate,
      resetRegistrationFlow,
      setAuthenticatedSession,
    ],
  );

  const adminLogout = useCallback(async (): Promise<void> => {
    await logout('/admin/login');
  }, [logout]);

  return {
    currentUser,
    isAuthenticated,
    isRestoringSession,
    isLoggingIn,
    isLoggingOut,
    submitAdminLogin,
    adminLogout,
  };
}
