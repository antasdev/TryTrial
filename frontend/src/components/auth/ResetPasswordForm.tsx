import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation } from 'react-router-dom';
import { useResetPasswordFlow } from '../../hooks/usePasswordRecovery';
import {
  resetPasswordFormSchema,
  type ResetPasswordFormValues,
} from '../../schemas/auth.schemas';
import { Alert } from '../common/Alert';
import { Button } from '../common/Button';
import { PasswordInput } from '../common/PasswordInput';
import { AuthCard } from './AuthCard';
import { AuthFooter } from './AuthFooter';
import { AuthHeader } from './AuthHeader';
import { PasswordStrength } from './PasswordStrength';

function extractResetTokenFromHash(rawHash: string): string | null {
  if (!rawHash) {
    return null;
  }

  const normalizedHash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const params = new URLSearchParams(normalizedHash);
  const token = params.get('token')?.trim();
  return token && token.length > 0 ? token : null;
}

export function ResetPasswordForm() {
  const location = useLocation();
  const { isSubmitting, submitResetPassword } = useResetPasswordFlow();
  const [resetToken, setResetToken] = useState<string | null>(() =>
    extractResetTokenFromHash(
      location.hash ||
        (typeof window !== 'undefined' ? window.location.hash : ''),
    ),
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [needsNewResetLink, setNeedsNewResetLink] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    // Immediately strip any URL fragment or query parameters from browser history.
    if (
      typeof window !== 'undefined' &&
      (window.location.hash.length > 0 || window.location.search.length > 0)
    ) {
      window.history.replaceState(
        null,
        '',
        window.location.pathname || '/reset-password',
      );
    }
  }, []);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const watchedPassword = useWatch({ control, name: 'newPassword' }) ?? '';

  const onSubmit = async (values: ResetPasswordFormValues): Promise<void> => {
    setServerError(null);
    setNeedsNewResetLink(false);

    const feedback = await submitResetPassword(resetToken, values);
    if (feedback.successMessage) {
      setResetToken(null);
      setSuccessMessage(feedback.successMessage);
    }
    if (feedback.bannerError) {
      setServerError(feedback.bannerError);
    }
    if (feedback.newPasswordFieldError) {
      setError('newPassword', {
        type: 'server',
        message: feedback.newPasswordFieldError,
      });
    }
    if (feedback.needsNewResetLink) {
      setNeedsNewResetLink(true);
    }
  };

  return (
    <AuthCard>
      <AuthHeader
        title="RESET PASSWORD"
        subtitle="Create a new strong password for your TryTrial account."
        badgeText="ACCOUNT RECOVERY"
      />

      {successMessage ? (
        <div className="mt-6 space-y-5">
          <Alert variant="success">{successMessage}</Alert>
          <Link
            to="/login"
            className="inline-flex min-h-[var(--height-btn-lg)] w-full items-center justify-center gap-2 rounded-button bg-gradient-to-r from-accent-start to-accent-end px-5 py-3.5 text-xs font-bold tracking-[0.14em] uppercase text-text-primary shadow-accent transition-all duration-[var(--duration-fast)] hover:brightness-110"
          >
            <span>CONTINUE TO SIGN IN</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : !resetToken ? (
        <div className="mt-6 space-y-5">
          <Alert variant="error">
            This password reset link is missing or has expired. Request a new
            password reset email to continue.
          </Alert>
          <Link
            to="/forgot-password"
            className="inline-flex min-h-[var(--height-btn-lg)] w-full items-center justify-center gap-2 rounded-button bg-gradient-to-r from-accent-start to-accent-end px-5 py-3.5 text-xs font-bold tracking-[0.14em] uppercase text-text-primary shadow-accent transition-all duration-[var(--duration-fast)] hover:brightness-110"
          >
            <span>REQUEST NEW RESET LINK</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <AuthFooter
            promptText="Remembered your password?"
            linkLabel="BACK TO SIGN IN"
            linkTo="/login"
          />
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="mt-6 space-y-4"
        >
          {serverError ? (
            <Alert variant="error">
              <div className="space-y-2">
                <p>{serverError}</p>
                {needsNewResetLink ? (
                  <Link
                    to="/forgot-password"
                    className="inline-block font-semibold text-text-primary underline underline-offset-2 hover:text-accent-bright"
                  >
                    Request a new password reset link →
                  </Link>
                ) : null}
              </div>
            </Alert>
          ) : null}

          <PasswordInput
            id="reset-new-password"
            label="NEW PASSWORD"
            required
            placeholder="Create a strong password"
            autoComplete="new-password"
            disabled={isSubmitting}
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />

          <PasswordStrength password={watchedPassword} />

          <PasswordInput
            id="reset-confirm-password"
            label="CONFIRM PASSWORD"
            required
            placeholder="Re-enter your new password"
            autoComplete="new-password"
            disabled={isSubmitting}
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />

          <Button
            type="submit"
            fullWidth
            isLoading={isSubmitting}
            loadingText="UPDATING PASSWORD..."
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            className="mt-2"
          >
            RESET PASSWORD
          </Button>

          <AuthFooter
            promptText="Back to your account?"
            linkLabel="SIGN IN"
            linkTo="/login"
          />
        </form>
      )}
    </AuthCard>
  );
}
