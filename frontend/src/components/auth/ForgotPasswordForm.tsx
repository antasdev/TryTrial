import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { useForgotPasswordFlow } from '../../hooks/usePasswordRecovery';
import {
  forgotPasswordFormSchema,
  type ForgotPasswordFormValues,
} from '../../schemas/auth.schemas';
import { Alert } from '../common/Alert';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { AuthCard } from './AuthCard';
import { AuthFooter } from './AuthFooter';
import { AuthHeader } from './AuthHeader';

export function ForgotPasswordForm() {
  const { isSubmitting, submitForgotPassword } = useForgotPasswordFlow();
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
    },
  });

  const onSubmit = async (values: ForgotPasswordFormValues): Promise<void> => {
    setServerError(null);

    const feedback = await submitForgotPassword(values);
    if (feedback.successMessage) {
      setSuccessMessage(feedback.successMessage);
    }
    if (feedback.bannerError) {
      setServerError(feedback.bannerError);
    }
    if (feedback.emailFieldError) {
      setError('email', { type: 'server', message: feedback.emailFieldError });
    }
  };

  return (
    <AuthCard>
      <AuthHeader
        title="FORGOT PASSWORD"
        subtitle="Enter your account email and we will send password reset instructions if an account exists."
        badgeText="ACCOUNT RECOVERY"
      />

      {successMessage ? (
        <div className="mt-6 space-y-5">
          <Alert variant="success">
            <div className="space-y-1.5">
              <p>{successMessage}</p>
              <p className="text-[11px] text-emerald-200/80">
                Reset links expire after 15 minutes. Check your inbox and spam
                folder before requesting another link.
              </p>
            </div>
          </Alert>

          <div className="space-y-3">
            <Link
              to="/login"
              className="inline-flex min-h-[var(--height-btn-lg)] w-full items-center justify-center gap-2 rounded-button bg-gradient-to-r from-accent-start to-accent-end px-5 py-3.5 text-xs font-bold tracking-[0.14em] uppercase text-text-primary shadow-accent transition-all duration-[var(--duration-fast)] hover:brightness-110"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>BACK TO SIGN IN</span>
            </Link>

            <Button
              type="button"
              variant="secondary"
              size="md"
              fullWidth
              onClick={() => {
                setSuccessMessage(null);
                setServerError(null);
              }}
            >
              Use another email address
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="mt-6 space-y-4"
        >
          {serverError ? <Alert variant="error">{serverError}</Alert> : null}

          <Input
            id="forgot-email"
            type="email"
            label="EMAIL ADDRESS"
            required
            placeholder="rahul.sharma@gmail.com"
            autoComplete="email"
            disabled={isSubmitting}
            rightIcon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
            error={errors.email?.message}
            {...register('email')}
          />

          <Button
            type="submit"
            fullWidth
            isLoading={isSubmitting}
            loadingText="SENDING RESET LINK..."
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            className="mt-2"
          >
            SEND RESET LINK
          </Button>

          <AuthFooter
            promptText="Remembered your password?"
            linkLabel="BACK TO SIGN IN"
            linkTo="/login"
          />
        </form>
      )}
    </AuthCard>
  );
}
