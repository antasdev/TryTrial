import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useLoginFlow } from '../../../hooks/useLoginFlow';
import { useAuthStore } from '../../../store/auth.store';
import {
  loginFormSchema,
  type LoginFormValues,
} from '../../../schemas/auth.schemas';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { AuthFooter } from '../../molecules/AuthFooter';
import { AuthHeader } from '../../molecules/AuthHeader';
import { FormField } from '../../molecules/FormField';
import { GoogleAuthButton } from '../../molecules/GoogleAuthButton';
import { PasswordInput } from '../../molecules/PasswordInput';

interface LoginLocationState {
  emailVerified?: boolean;
  verifiedEmail?: string;
  accountDeactivated?: boolean;
  erasureCancelled?: boolean;
  from?: {
    pathname?: string;
    search?: string;
  };
}

export function LoginForm() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeState = (location.state as LoginLocationState | null) ?? null;

  const {
    submitLogin,
    proceedToEmailVerification,
    startGoogleAuth,
    resolveOAuthErrorMessage,
    isLoggingIn,
  } = useLoginFlow();
  const accountDeactivatedNotice = useAuthStore(
    (state) => state.accountDeactivatedNotice,
  );
  const clearAccountDeactivatedNotice = useAuthStore(
    (state) => state.clearAccountDeactivatedNotice,
  );

  const [serverError, setServerError] = useState<string | null>(() =>
    resolveOAuthErrorMessage(searchParams.get('oauthError')),
  );
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!searchParams.has('oauthError')) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('oauthError');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const googleRedirectPath =
    routeState?.from?.pathname &&
    routeState.from.pathname !== '/login' &&
    routeState.from.pathname !== '/register'
      ? `${routeState.from.pathname}${routeState.from.search ?? ''}`
      : '/passport';

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      email: routeState?.verifiedEmail ?? '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues): Promise<void> => {
    setServerError(null);
    setUnverifiedEmail(null);
    clearAccountDeactivatedNotice();

    const feedback = await submitLogin(values);

    if (feedback.bannerError) {
      setServerError(feedback.bannerError);
    }
    if (feedback.unverifiedEmail) {
      setUnverifiedEmail(feedback.unverifiedEmail);
    }

    const entries = Object.entries(feedback.fieldErrors) as Array<
      [keyof LoginFormValues, string | undefined]
    >;
    for (const [field, message] of entries) {
      if (message) {
        setError(field, { type: 'server', message });
      }
    }
  };

  return (
    <Card>
      <AuthHeader
        title="SIGN IN TO TRYTRIAL"
        subtitle="Access your TryTrial user account and profile."
        badgeText="ACCOUNT PORTAL"
      />

      {routeState?.emailVerified && !serverError ? (
        <Alert variant="success" className="mt-5">
          Your email has been verified and your TryTrial account is active. Sign
          in below to continue.
        </Alert>
      ) : null}

      {(routeState?.accountDeactivated || accountDeactivatedNotice) &&
      !serverError ? (
        <Alert variant="info" className="mt-5">
          Your TryTrial account has been deactivated and you have been signed
          out. Normal access is unavailable while the account remains inactive.
        </Alert>
      ) : null}

      {routeState?.erasureCancelled && !serverError ? (
        <Alert variant="success" className="mt-5">
          Your pending account erasure request was cancelled and your TryTrial
          account is active again. Sign in below to continue.
        </Alert>
      ) : null}

      {serverError ? (
        <Alert variant="error" className="mt-5">
          <div className="space-y-2">
            <p>{serverError}</p>
            {unverifiedEmail ? (
              <button
                type="button"
                onClick={() => proceedToEmailVerification(unverifiedEmail)}
                className="cursor-pointer font-semibold text-text-primary underline underline-offset-2 hover:text-accent-bright"
              >
                Verify your email now →
              </button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="mt-5 space-y-3.5"
      >
        <FormField
          id="login-email"
          type="email"
          label="EMAIL ADDRESS"
          required
          placeholder="rahul.sharma@gmail.com"
          autoComplete="email"
          disabled={isLoggingIn}
          rightIcon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="space-y-1.5">
          <PasswordInput
            id="login-password"
            required
            placeholder="Enter your password"
            autoComplete="current-password"
            disabled={isLoggingIn}
            error={errors.password?.message}
            {...register('password')}
          />
          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className="text-[11px] font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:text-accent-bright focus:outline-none focus:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <Button
          type="submit"
          fullWidth
          isLoading={isLoggingIn}
          loadingText="SIGNING IN..."
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          className="mt-2"
        >
          SIGN IN
        </Button>

        <GoogleAuthButton
          disabled={isLoggingIn}
          onStart={() => {
            setServerError(null);
            setUnverifiedEmail(null);
            startGoogleAuth(googleRedirectPath);
          }}
        />

        <AuthFooter
          promptText="New to TryTrial?"
          linkLabel="CREATE ACCOUNT"
          linkTo="/register"
        />
      </form>
    </Card>
  );
}
