import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiServiceError } from '../services/api';
import { profileService } from '../services/profile.service';
import { useAuthStore } from '../store/auth.store';
import type {
  AccountErasureStatusResult,
  CancelAccountErasureResult,
} from '../types/profile.types';

export type AccountActionOutcome =
  | { ok: true }
  | { ok: false; errorMessage: string };

export type ErasureStatusOutcome =
  | { ok: true; status: AccountErasureStatusResult }
  | { ok: false; tokenInvalid: boolean; errorMessage: string };

export type ErasureCancelOutcome =
  | { ok: true; result: CancelAccountErasureResult }
  | {
      ok: false;
      tokenInvalid: boolean;
      cancellationExpired: boolean;
      finalizationUncertain: boolean;
      errorMessage: string;
    };

function mapLifecycleErrorMessage(
  error: unknown,
  fallbackMessage: string,
): string {
  if (!(error instanceof ApiServiceError)) {
    return fallbackMessage;
  }

  if (
    error.statusCode === 422 ||
    error.code === 'INVALID_MEMBERSHIP_STATE' ||
    error.code === 'CLUB_HAS_ACTIVE_PLAYERS'
  ) {
    return (
      error.message ||
      'Sole active club managers must transfer manager responsibility or deactivate the club before completing this action.'
    );
  }

  if (error.statusCode === 401 || error.code === 'UNAUTHORIZED') {
    return 'Your session has expired. Please sign in again before continuing.';
  }

  if (error.code === 'ACCOUNT_SUSPENDED') {
    return error.message || 'Your account access remains restricted.';
  }

  if (error.code.startsWith('ACCOUNT_')) {
    return (
      error.message ||
      'Your current account status does not permit this action.'
    );
  }

  if (
    error.isNetworkError ||
    (error.statusCode !== null && error.statusCode >= 500)
  ) {
    return (
      error.message ||
      'A connection or server error occurred. Please retry in a moment.'
    );
  }

  return error.message || fallbackMessage;
}

export function useAccountLifecycle() {
  const navigate = useNavigate();

  const erasureSession = useAuthStore((state) => state.erasureSession);
  const clearAuthSession = useAuthStore((state) => state.clearAuthSession);
  const markAccountDeactivated = useAuthStore(
    (state) => state.markAccountDeactivated,
  );
  const setErasureSessionFromRequest = useAuthStore(
    (state) => state.setErasureSessionFromRequest,
  );
  const applyErasureStatusResult = useAuthStore(
    (state) => state.applyErasureStatusResult,
  );
  const applyErasureCancelResult = useAuthStore(
    (state) => state.applyErasureCancelResult,
  );
  const invalidateErasureToken = useAuthStore(
    (state) => state.invalidateErasureToken,
  );
  const clearErasureSession = useAuthStore(
    (state) => state.clearErasureSession,
  );

  const [isDeactivating, setIsDeactivating] = useState(false);
  const [isRequestingErasure, setIsRequestingErasure] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isCancellingErasure, setIsCancellingErasure] = useState(false);

  const deactivateInFlightRef = useRef(false);
  const erasureRequestInFlightRef = useRef(false);
  const statusInFlightRef = useRef(false);
  const cancelInFlightRef = useRef(false);

  const deactivateAccount =
    useCallback(async (): Promise<AccountActionOutcome | null> => {
      if (deactivateInFlightRef.current) {
        return null;
      }

      deactivateInFlightRef.current = true;
      setIsDeactivating(true);

      try {
        await profileService.deactivateOwnAccount();
        clearErasureSession();
        markAccountDeactivated();
        clearAuthSession();
        navigate('/login', {
          replace: true,
          state: { accountDeactivated: true },
        });
        return { ok: true };
      } catch (error: unknown) {
        return {
          ok: false,
          errorMessage: mapLifecycleErrorMessage(
            error,
            'Unable to deactivate your account right now. Please try again.',
          ),
        };
      } finally {
        deactivateInFlightRef.current = false;
        setIsDeactivating(false);
      }
    }, [
      clearAuthSession,
      clearErasureSession,
      markAccountDeactivated,
      navigate,
    ]);

  const requestErasure =
    useCallback(async (): Promise<AccountActionOutcome | null> => {
      if (erasureRequestInFlightRef.current) {
        return null;
      }

      erasureRequestInFlightRef.current = true;
      setIsRequestingErasure(true);

      try {
        const result = await profileService.requestAccountErasure();
        setErasureSessionFromRequest(result);
        clearAuthSession();
        navigate('/account-erasure', { replace: true });
        return { ok: true };
      } catch (error: unknown) {
        return {
          ok: false,
          errorMessage: mapLifecycleErrorMessage(
            error,
            'Unable to submit your account erasure request right now. Please try again.',
          ),
        };
      } finally {
        erasureRequestInFlightRef.current = false;
        setIsRequestingErasure(false);
      }
    }, [clearAuthSession, navigate, setErasureSessionFromRequest]);

  const refreshErasureStatus =
    useCallback(async (): Promise<ErasureStatusOutcome | null> => {
      const token = useAuthStore.getState().erasureSession?.erasureActionToken;
      if (!token) {
        return {
          ok: false,
          tokenInvalid: true,
          errorMessage:
            'Your erasure status session is missing or has expired. Sign in with your email and password to recover it.',
        };
      }

      if (statusInFlightRef.current) {
        return null;
      }

      statusInFlightRef.current = true;
      setIsLoadingStatus(true);

      try {
        const status = await profileService.getAccountErasureStatus({
          erasureActionToken: token,
        });
        applyErasureStatusResult(status);
        return { ok: true, status };
      } catch (error: unknown) {
        if (
          error instanceof ApiServiceError &&
          (error.code === 'VERIFICATION_TOKEN_INVALID' ||
            error.statusCode === 401)
        ) {
          invalidateErasureToken();
          return {
            ok: false,
            tokenInvalid: true,
            errorMessage:
              'Your short-lived erasure status session is no longer valid or has expired. Sign in again to retrieve a fresh status session.',
          };
        }

        return {
          ok: false,
          tokenInvalid: false,
          errorMessage: mapLifecycleErrorMessage(
            error,
            'Unable to retrieve your erasure status right now. Please retry.',
          ),
        };
      } finally {
        statusInFlightRef.current = false;
        setIsLoadingStatus(false);
      }
    }, [applyErasureStatusResult, invalidateErasureToken]);

  const cancelErasure =
    useCallback(async (): Promise<ErasureCancelOutcome | null> => {
      const token = useAuthStore.getState().erasureSession?.erasureActionToken;
      if (!token) {
        return {
          ok: false,
          tokenInvalid: true,
          cancellationExpired: false,
          finalizationUncertain: false,
          errorMessage:
            'Your erasure cancellation session is missing or has expired. Sign in with your email and password to recover it.',
        };
      }

      if (cancelInFlightRef.current) {
        return null;
      }

      cancelInFlightRef.current = true;
      setIsCancellingErasure(true);

      try {
        const result = await profileService.cancelAccountErasure({
          erasureActionToken: token,
        });
        applyErasureCancelResult(result);
        return { ok: true, result };
      } catch (error: unknown) {
        if (error instanceof ApiServiceError) {
          if (
            error.code === 'ERASURE_CANCELLATION_EXPIRED' ||
            error.statusCode === 409
          ) {
            invalidateErasureToken();
            return {
              ok: false,
              tokenInvalid: false,
              cancellationExpired: true,
              finalizationUncertain: false,
              errorMessage:
                error.message ||
                'The 30-day erasure grace period has expired or this request is no longer cancellable.',
            };
          }

          if (
            error.code === 'VERIFICATION_TOKEN_INVALID' ||
            error.statusCode === 401
          ) {
            invalidateErasureToken();
            return {
              ok: false,
              tokenInvalid: true,
              cancellationExpired: false,
              finalizationUncertain: false,
              errorMessage:
                'Your cancellation session is invalid, expired, or already used. Sign in again to check your account status.',
            };
          }

          if (error.statusCode === 503 || error.code === 'SERVICE_UNAVAILABLE') {
            return {
              ok: false,
              tokenInvalid: false,
              cancellationExpired: false,
              finalizationUncertain: true,
              errorMessage:
                error.message ||
                'Cancellation may have been processed, but session finalization could not be confirmed. Refresh status or sign in to verify your account state.',
            };
          }
        }

        return {
          ok: false,
          tokenInvalid: false,
          cancellationExpired: false,
          finalizationUncertain: false,
          errorMessage: mapLifecycleErrorMessage(
            error,
            'Unable to cancel your account erasure request right now. Please try again.',
          ),
        };
      } finally {
        cancelInFlightRef.current = false;
        setIsCancellingErasure(false);
      }
    }, [applyErasureCancelResult, invalidateErasureToken]);

  return {
    erasureSession,
    isDeactivating,
    isRequestingErasure,
    isLoadingStatus,
    isCancellingErasure,
    deactivateAccount,
    requestErasure,
    refreshErasureStatus,
    cancelErasure,
    clearErasureSession,
  };
}
