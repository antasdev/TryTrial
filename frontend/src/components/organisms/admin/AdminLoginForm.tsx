import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Mail, ShieldAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useAdminLoginFlow } from '../../../hooks/useAdminLoginFlow';
import {
  loginFormSchema,
  type LoginFormValues,
} from '../../../schemas/auth.schemas';
import { USER_ROLE } from '../../../types/auth.types';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { AuthHeader } from '../../molecules/AuthHeader';
import { ButtonLink } from '../../molecules/ButtonLink';
import { FormField } from '../../molecules/FormField';
import { PasswordInput } from '../../molecules/PasswordInput';

export function AdminLoginForm() {
  const { currentUser, isAuthenticated, isLoggingIn, submitAdminLogin } =
    useAdminLoginFlow();

  const [bannerError, setBannerError] = useState<string | null>(null);

  const isNonAdminSignedIn =
    isAuthenticated &&
    currentUser !== null &&
    currentUser.role !== USER_ROLE.ADMIN;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: '',
      password: '',
    },
    mode: 'onBlur',
    reValidateMode: 'onChange',
  });

  const onSubmit = handleSubmit(async (values) => {
    setBannerError(null);
    const feedback = await submitAdminLogin(values);

    if (feedback.fieldErrors.email) {
      setError('email', {
        type: 'server',
        message: feedback.fieldErrors.email,
      });
    }
    if (feedback.fieldErrors.password) {
      setError('password', {
        type: 'server',
        message: feedback.fieldErrors.password,
      });
    }
    if (feedback.bannerError) {
      setBannerError(feedback.bannerError);
    }
  });

  return (
    <Card className="w-full max-w-[460px] p-5 sm:p-6">
      <AuthHeader
        badgeText="RESTRICTED ADMIN ACCESS"
        badgeIcon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
        title="Admin Sign In"
        subtitle="Sign in with an authorized TryTrial administrator account."
      />

      {isNonAdminSignedIn ? (
        <Alert
          id="admin-non-admin-session-notice"
          variant="warning"
          className="mt-4"
        >
          <div className="space-y-2">
            <p className="font-semibold text-amber-100">
              Your current session ({currentUser.email}) is a standard player
              account and does not have administrator access.
            </p>
            <p className="text-amber-200/85">
              Return to your player passport, or sign in below using an
              administrator account.
            </p>
            <div className="pt-1">
              <ButtonLink
                to="/passport"
                variant="outline"
                size="sm"
                fullWidth={false}
              >
                Return to Player Passport
              </ButtonLink>
            </div>
          </div>
        </Alert>
      ) : null}

      {bannerError ? (
        <Alert id="admin-login-error-banner" variant="error" className="mt-4">
          {bannerError}
        </Alert>
      ) : null}

      <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
        <FormField
          id="admin-login-email"
          type="email"
          label="ADMINISTRATOR EMAIL"
          required
          placeholder="admin@trytrial.com"
          autoComplete="email"
          disabled={isLoggingIn}
          rightIcon={<Mail className="h-4 w-4" aria-hidden="true" />}
          error={errors.email?.message}
          {...register('email')}
        />

        <PasswordInput
          id="admin-login-password"
          label="PASSWORD"
          required
          placeholder="Enter administrator password"
          autoComplete="current-password"
          disabled={isLoggingIn}
          error={errors.password?.message}
          {...register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isLoggingIn}
          loadingText="Signing in..."
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          SIGN IN TO ADMIN PORTAL
        </Button>
      </form>

      <div className="mt-5 border-t border-border-subtle pt-4 text-center text-xs text-text-secondary">
        Looking for the player portal?{' '}
        <ButtonLink
          to="/login"
          variant="ghost"
          size="sm"
          fullWidth={false}
          className="h-auto px-1.5 py-0.5 text-xs font-semibold text-accent-bright"
        >
          Player Sign In
        </ButtonLink>
      </div>
    </Card>
  );
}
