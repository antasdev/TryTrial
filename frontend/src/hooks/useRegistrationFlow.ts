import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RegisterFormValues } from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import { authService } from '../services/auth.service';
import { useAuthStore } from '../store/auth.store';
import {
  ACCOUNT_STATUS,
  type ApiValidationIssue,
} from '../types/auth.types';

export interface RegistrationSubmitFeedback {
  bannerError: string | null;
  fieldErrors: Partial<Record<keyof RegisterFormValues, string>>;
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

function extractRetryAfterSeconds(details: unknown): number | null {
  if (typeof details !== 'object' || details === null) return null;
  if (!('retryAfterSeconds' in details)) return null;
  const value = (details as Record<string, unknown>).retryAfterSeconds;
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.ceil(value)
    : null;
}

export function useRegistrationFlow() {
  const navigate = useNavigate();
  const {
    pendingEmail,
    accountStatus,
    otpSentOnRegister,
    otpExpiresAtMs,
    resendAvailableAtMs,
    emailVerifiedAt,
    verifyError,
    verifyInfo,
    setVerifyError,
    setVerifyInfo,
    setPendingRegistration,
    setPendingRecoveryEmail,
    claimVerificationToken,
    applyVerificationStatus,
    markVerificationTokenConsumed,
    updateResendTimers,
    setResendCooldownUntil,
    markEmailVerified,
    resetRegistrationFlow,
  } = useAuthStore();

  const [isRegistering, setIsRegistering] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isSyncingStatus, setIsSyncingStatus] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Synchronous in-flight locks prevent duplicate requests from rapid multi-clicks
  const registerInFlightRef = useRef(false);
  const verifyInFlightRef = useRef(false);
  const resendInFlightRef = useRef(false);

  useEffect(() => {
    if (!resendAvailableAtMs && !otpExpiresAtMs) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [resendAvailableAtMs, otpExpiresAtMs]);

  const resendCooldownRemainingSeconds = resendAvailableAtMs
    ? Math.max(0, Math.ceil((resendAvailableAtMs - nowMs) / 1000))
    : 0;

  const otpRemainingSeconds = otpExpiresAtMs
    ? Math.max(0, Math.ceil((otpExpiresAtMs - nowMs) / 1000))
    : 0;

  const isVerified =
    accountStatus === ACCOUNT_STATUS.ACTIVE || emailVerifiedAt !== null;

  const submitRegistration = useCallback(
    async (
      values: RegisterFormValues,
    ): Promise<RegistrationSubmitFeedback> => {
      if (registerInFlightRef.current) {
        return { bannerError: null, fieldErrors: {} };
      }

      registerInFlightRef.current = true;
      setIsRegistering(true);
      try {
        // Send strictly the backend RegisterRequestDto contract (never confirmPassword)
        const result = await authService.register({
          email: values.email.trim().toLowerCase(),
          password: values.password,
          userName: values.userName.trim().toLowerCase(),
          displayName: values.displayName.trim(),
        });

        setPendingRegistration(result);
        navigate('/verify-email');
        return { bannerError: null, fieldErrors: {} };
      } catch (error: unknown) {
        const apiError =
          error instanceof ApiServiceError
            ? error
            : new ApiServiceError({
                statusCode: null,
                code: 'UNKNOWN_ERROR',
                message: 'Registration failed. Please try again.',
                isNetworkError: false,
              });

        const fieldErrors: Partial<Record<keyof RegisterFormValues, string>> =
          {};

        if (apiError.code === 'EMAIL_ALREADY_REGISTERED') {
          fieldErrors.email = apiError.message;
          return { bannerError: apiError.message, fieldErrors };
        }

        if (apiError.code === 'USERNAME_TAKEN') {
          fieldErrors.userName = apiError.message;
          return { bannerError: apiError.message, fieldErrors };
        }

        if (apiError.code === 'VALIDATION_ERROR') {
          const issues = extractValidationDetails(apiError.details);
          for (const issue of issues) {
            if (
              issue.field === 'email' ||
              issue.field === 'userName' ||
              issue.field === 'displayName' ||
              issue.field === 'password'
            ) {
              fieldErrors[issue.field] = issue.message;
            }
          }
          return {
            bannerError:
              issues[0]?.message ?? 'Please check the highlighted form fields.',
            fieldErrors,
          };
        }

        if (
          apiError.code === 'SERVICE_UNAVAILABLE' &&
          typeof apiError.details === 'object' &&
          apiError.details !== null &&
          'status' in apiError.details &&
          (apiError.details as Record<string, unknown>).status ===
            ACCOUNT_STATUS.PENDING_VERIFICATION
        ) {
          setPendingRecoveryEmail(values.email);
          navigate('/verify-email');
          return { bannerError: null, fieldErrors: {} };
        }

        return { bannerError: apiError.message, fieldErrors };
      } finally {
        registerInFlightRef.current = false;
        setIsRegistering(false);
      }
    },
    [navigate, setPendingRecoveryEmail, setPendingRegistration],
  );

  const syncVerificationStatusOnce = useCallback(async () => {
    if (isVerified) return;
    const claimedToken = claimVerificationToken();
    if (!claimedToken) return;

    setIsSyncingStatus(true);
    try {
      const statusResult = await authService.getVerificationStatus({
        verificationToken: claimedToken,
      });
      applyVerificationStatus(statusResult);
      if (statusResult.isVerified) {
        setVerifyInfo('Your email address is already verified.');
      }
    } catch (error: unknown) {
      if (
        error instanceof ApiServiceError &&
        error.code === 'VERIFICATION_TOKEN_INVALID'
      ) {
        markVerificationTokenConsumed();
      }
    } finally {
      setIsSyncingStatus(false);
    }
  }, [
    applyVerificationStatus,
    claimVerificationToken,
    isVerified,
    markVerificationTokenConsumed,
    setVerifyInfo,
  ]);

  const submitOtpVerification = useCallback(
    async (otp: string, overrideEmail?: string): Promise<boolean> => {
      if (verifyInFlightRef.current) {
        return false;
      }

      const emailToVerify = (overrideEmail ?? pendingEmail ?? '')
        .trim()
        .toLowerCase();
      if (!emailToVerify) {
        setVerifyError(
          'No registration email found. Please register your account again.',
        );
        return false;
      }

      verifyInFlightRef.current = true;
      setIsVerifying(true);
      setVerifyError(null);
      setVerifyInfo(null);

      try {
        const result = await authService.verifyEmail({
          email: emailToVerify,
          otp: otp.trim(),
        });
        markEmailVerified(result);
        return true;
      } catch (error: unknown) {
        if (error instanceof ApiServiceError) {
          if (error.code === 'ACCOUNT_ALREADY_VERIFIED') {
            markEmailVerified({
              userId: '',
              status: ACCOUNT_STATUS.ACTIVE,
              emailVerifiedAt: new Date().toISOString(),
            });
            setVerifyInfo('This account email address is already verified.');
            return true;
          }
          setVerifyError(error.message);
        } else {
          setVerifyError('Unable to verify your email right now.');
        }
        return false;
      } finally {
        verifyInFlightRef.current = false;
        setIsVerifying(false);
      }
    },
    [markEmailVerified, pendingEmail, setVerifyError, setVerifyInfo],
  );

  const requestResendOtp = useCallback(
    async (overrideEmail?: string): Promise<boolean> => {
      if (resendInFlightRef.current) {
        return false;
      }

      const emailToSend = (overrideEmail ?? pendingEmail ?? '')
        .trim()
        .toLowerCase();
      if (!emailToSend) {
        setVerifyError(
          'Missing email address for OTP resend. Please register again.',
        );
        return false;
      }

      resendInFlightRef.current = true;
      setIsResending(true);
      setVerifyError(null);
      setVerifyInfo(null);

      try {
        const result = await authService.resendOtp({ email: emailToSend });
        updateResendTimers(
          result.otpExpiresInSeconds,
          result.resendCooldownSeconds,
        );
        setVerifyInfo(
          `A fresh 6-digit verification code has been sent to ${emailToSend}.`,
        );
        return true;
      } catch (error: unknown) {
        if (error instanceof ApiServiceError) {
          if (error.code === 'ACCOUNT_ALREADY_VERIFIED') {
            markEmailVerified({
              userId: '',
              status: ACCOUNT_STATUS.ACTIVE,
              emailVerifiedAt: new Date().toISOString(),
            });
            setVerifyInfo('This account email address is already verified.');
            return true;
          }
          if (error.code === 'OTP_RESEND_COOLDOWN') {
            const retryAfter = extractRetryAfterSeconds(error.details);
            if (retryAfter !== null) {
              setResendCooldownUntil(Date.now() + retryAfter * 1000);
            }
          }
          setVerifyError(error.message);
        } else {
          setVerifyError('Failed to resend OTP. Please try again.');
        }
        return false;
      } finally {
        resendInFlightRef.current = false;
        setIsResending(false);
      }
    },
    [
      markEmailVerified,
      pendingEmail,
      setResendCooldownUntil,
      setVerifyError,
      setVerifyInfo,
      updateResendTimers,
    ],
  );

  const startGoogleAuth = useCallback((redirectPath?: string): void => {
    authService.startGoogleAuth(redirectPath);
  }, []);

  return {
    pendingEmail,
    accountStatus,
    otpSentOnRegister,
    otpExpiresAtMs,
    resendAvailableAtMs,
    emailVerifiedAt,
    isVerified,
    isRegistering,
    isVerifying,
    isResending,
    isSyncingStatus,
    resendCooldownRemainingSeconds,
    otpRemainingSeconds,
    hasOtpExpiry: otpExpiresAtMs !== null,
    verifyError,
    verifyInfo,
    setVerifyError,
    setVerifyInfo,
    submitRegistration,
    syncVerificationStatusOnce,
    submitOtpVerification,
    requestResendOtp,
    startGoogleAuth,
    resetRegistrationFlow,
  };
}
