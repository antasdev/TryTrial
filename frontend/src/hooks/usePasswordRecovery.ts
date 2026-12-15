import { useCallback, useRef, useState } from 'react';
import type {
  ForgotPasswordFormValues,
  ResetPasswordFormValues,
} from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import { authService } from '../services/auth.service';
import type { ApiValidationIssue } from '../types/auth.types';

function extractRetryAfterSeconds(details: unknown): number | null {
  if (
    typeof details === 'object' &&
    details !== null &&
    'retryAfterSeconds' in details &&
    typeof details.retryAfterSeconds === 'number' &&
    Number.isFinite(details.retryAfterSeconds) &&
    details.retryAfterSeconds > 0
  ) {
    return Math.ceil(details.retryAfterSeconds);
  }
  return null;
}

function extractValidationIssues(details: unknown): ApiValidationIssue[] {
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

export interface ForgotPasswordSubmitFeedback {
  successMessage: string | null;
  bannerError: string | null;
  emailFieldError: string | null;
}

export interface ResetPasswordSubmitFeedback {
  successMessage: string | null;
  bannerError: string | null;
  newPasswordFieldError: string | null;
  needsNewResetLink: boolean;
}

export function useForgotPasswordFlow() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const submitForgotPassword = useCallback(
    async (
      values: ForgotPasswordFormValues,
    ): Promise<ForgotPasswordSubmitFeedback> => {
      if (inFlightRef.current) {
        return {
          successMessage: null,
          bannerError: null,
          emailFieldError: null,
        };
      }

      inFlightRef.current = true;
      setIsSubmitting(true);

      try {
        const result = await authService.forgotPassword({
          email: values.email.trim().toLowerCase(),
        });
        return {
          successMessage: result.message,
          bannerError: null,
          emailFieldError: null,
        };
      } catch (error: unknown) {
        if (error instanceof ApiServiceError) {
          if (error.code === 'VALIDATION_ERROR') {
            const emailIssue = extractValidationIssues(error.details).find(
              (issue) => issue.field === 'email',
            );
            if (emailIssue) {
              return {
                successMessage: null,
                bannerError: null,
                emailFieldError: emailIssue.message,
              };
            }
          }

          if (error.code === 'PASSWORD_RESET_COOLDOWN') {
            const retryAfter = extractRetryAfterSeconds(error.details);
            return {
              successMessage: null,
              bannerError: retryAfter
                ? `${error.message} Try again in about ${retryAfter}s.`
                : error.message,
              emailFieldError: null,
            };
          }

          return {
            successMessage: null,
            bannerError: error.message,
            emailFieldError: null,
          };
        }

        return {
          successMessage: null,
          bannerError:
            'Unable to process your request right now. Please try again.',
          emailFieldError: null,
        };
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [],
  );

  return { isSubmitting, submitForgotPassword };
}

export function useResetPasswordFlow() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const submitResetPassword = useCallback(
    async (
      token: string | null,
      values: ResetPasswordFormValues,
    ): Promise<ResetPasswordSubmitFeedback> => {
      if (!token || inFlightRef.current) {
        return {
          successMessage: null,
          bannerError: null,
          newPasswordFieldError: null,
          needsNewResetLink: false,
        };
      }

      inFlightRef.current = true;
      setIsSubmitting(true);

      try {
        const result = await authService.resetPassword({
          token,
          newPassword: values.newPassword,
        });
        return {
          successMessage: result.message,
          bannerError: null,
          newPasswordFieldError: null,
          needsNewResetLink: false,
        };
      } catch (error: unknown) {
        if (error instanceof ApiServiceError) {
          if (error.code === 'VALIDATION_ERROR') {
            const issues = extractValidationIssues(error.details);
            const passwordIssue = issues.find(
              (issue) => issue.field === 'newPassword',
            );
            if (passwordIssue) {
              return {
                successMessage: null,
                bannerError: null,
                newPasswordFieldError: passwordIssue.message,
                needsNewResetLink: false,
              };
            }

            const tokenIssue = issues.find((issue) => issue.field === 'token');
            if (tokenIssue) {
              return {
                successMessage: null,
                bannerError: tokenIssue.message,
                newPasswordFieldError: null,
                needsNewResetLink: true,
              };
            }
          }

          return {
            successMessage: null,
            bannerError: error.message,
            newPasswordFieldError: null,
            needsNewResetLink:
              error.code === 'PASSWORD_RESET_TOKEN_INVALID' ||
              error.code === 'SERVICE_UNAVAILABLE',
          };
        }

        return {
          successMessage: null,
          bannerError:
            'Unable to reset your password right now. Please try again.',
          newPasswordFieldError: null,
          needsNewResetLink: false,
        };
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [],
  );

  return { isSubmitting, submitResetPassword };
}
