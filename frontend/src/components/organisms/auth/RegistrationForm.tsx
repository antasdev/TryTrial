import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, AtSign, Mail, User } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useRegistrationFlow } from '../../../hooks/useRegistrationFlow';
import {
  evaluatePasswordStrength,
  registerFormSchema,
  type RegisterFormValues,
} from '../../../schemas/auth.schemas';
import { Alert } from '../../atoms/Alert';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { AuthFooter } from '../../molecules/AuthFooter';
import { AuthHeader } from '../../molecules/AuthHeader';
import { CheckboxField } from '../../molecules/CheckboxField';
import { FormField } from '../../molecules/FormField';
import { GoogleAuthButton } from '../../molecules/GoogleAuthButton';
import { Modal } from '../../molecules/Modal';
import { PasswordInput } from '../../molecules/PasswordInput';
import { PasswordStrength } from '../../molecules/PasswordStrength';

export function RegistrationForm() {
  const { submitRegistration, startGoogleAuth, isRegistering } =
    useRegistrationFlow();
  const [serverError, setServerError] = useState<string | null>(null);
  const [legalDialog, setLegalDialog] = useState<'terms' | 'privacy' | null>(
    null,
  );

  const {
    register,
    handleSubmit,
    setError,
    trigger,
    control,
    formState: { errors, dirtyFields, touchedFields },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      userName: '',
      displayName: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });

  const watchedPassword = useWatch({ control, name: 'password' }) ?? '';
  const watchedConfirmPassword =
    useWatch({ control, name: 'confirmPassword' }) ?? '';
  const watchedTerms = useWatch({ control, name: 'acceptTerms' }) ?? false;

  useEffect(() => {
    if (
      dirtyFields.confirmPassword ||
      touchedFields.confirmPassword ||
      watchedConfirmPassword.length > 0
    ) {
      void trigger('confirmPassword');
    }
  }, [
    watchedPassword,
    watchedConfirmPassword,
    dirtyFields.confirmPassword,
    touchedFields.confirmPassword,
    trigger,
  ]);

  const passwordStrength = evaluatePasswordStrength(watchedPassword);

  const onSubmit = async (values: RegisterFormValues): Promise<void> => {
    setServerError(null);
    const feedback = await submitRegistration(values);

    if (feedback.bannerError) {
      setServerError(feedback.bannerError);
    }

    const entries = Object.entries(feedback.fieldErrors) as Array<
      [keyof RegisterFormValues, string | undefined]
    >;
    for (const [field, message] of entries) {
      if (message) {
        setError(field, { type: 'server', message });
      }
    }
  };

  return (
    <>
      <Card>
        <AuthHeader
          title="CREATE PLAYER ACCOUNT"
          subtitle={
            <>
              Join{' '}
              <strong className="font-semibold text-white">
                48,000+ verified footballers
              </strong>{' '}
              and get scouted across India. Add profile details anytime after
              verification.
            </>
          }
          badgeText="STEP 01/02"
        />

        {serverError ? (
          <Alert variant="error" className="mt-5">
            {serverError}
          </Alert>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="mt-4 space-y-3 xl:mt-5 xl:space-y-3.5"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              id="userName"
              label="USER NAME"
              rightLabel="Handle"
              placeholder="rahul_striker9"
              autoComplete="username"
              disabled={isRegistering}
              leftAdornment={<span>@</span>}
              rightIcon={<AtSign className="h-3.5 w-3.5" aria-hidden="true" />}
              helperText="3-50 chars: letters, numbers, underscores"
              error={errors.userName?.message}
              {...register('userName')}
            />

            <FormField
              id="displayName"
              label="DISPLAY NAME"
              placeholder="Rahul Sharma"
              autoComplete="name"
              disabled={isRegistering}
              rightIcon={<User className="h-3.5 w-3.5" aria-hidden="true" />}
              helperText="Official name on TryTrial roster"
              error={errors.displayName?.message}
              {...register('displayName')}
            />
          </div>

          <FormField
            id="email"
            type="email"
            label="EMAIL ADDRESS"
            placeholder="rahul.sharma@gmail.com"
            autoComplete="email"
            disabled={isRegistering}
            rightIcon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
            error={errors.email?.message}
            {...register('email')}
          />

          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <PasswordInput
                id="password"
                placeholder="Athletic_Pro2026#"
                autoComplete="new-password"
                disabled={isRegistering}
                error={errors.password?.message}
                {...register('password')}
              />

              <PasswordInput
                id="confirmPassword"
                label="CONFIRM PASSWORD"
                placeholder="Re-enter your password"
                autoComplete="new-password"
                disabled={isRegistering}
                error={errors.confirmPassword?.message}
                {...register('confirmPassword')}
              />
            </div>

            <PasswordStrength
              score={passwordStrength.score}
              label={passwordStrength.label}
              showRequirements={watchedPassword.length > 0}
              requirements={[
                { label: '8+ chars', met: passwordStrength.checks.minLength },
                { label: 'Uppercase', met: passwordStrength.checks.hasUpper },
                { label: 'Lowercase', met: passwordStrength.checks.hasLower },
                { label: 'Number', met: passwordStrength.checks.hasNumber },
                { label: 'Symbol', met: passwordStrength.checks.hasSpecial },
              ]}
            />
          </div>

          <div className="pt-0.5">
            <CheckboxField
              id="acceptTerms"
              checked={watchedTerms}
              disabled={isRegistering}
              aria-label="Agree to TryTrial Terms of Service and Privacy Policy"
              error={errors.acceptTerms?.message}
              label={
                <>
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={() => setLegalDialog('terms')}
                    className="cursor-pointer font-medium text-text-primary underline underline-offset-2 hover:text-accent-bright"
                  >
                    TryTrial Terms of Service
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={() => setLegalDialog('privacy')}
                    className="cursor-pointer font-medium text-text-primary underline underline-offset-2 hover:text-accent-bright"
                  >
                    Privacy Policy
                  </button>
                  .
                </>
              }
              {...register('acceptTerms')}
            />
          </div>

          <Button
            type="submit"
            fullWidth
            isLoading={isRegistering}
            loadingText="CREATING ACCOUNT..."
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            className="mt-1"
          >
            CREATE ACCOUNT
          </Button>

          <GoogleAuthButton
            disabled={isRegistering}
            onStart={() => {
              setServerError(null);
              startGoogleAuth();
            }}
          />

          <AuthFooter
            promptText="Already registered?"
            linkLabel="LOG IN"
            linkTo="/login"
          />
        </form>
      </Card>

      <Modal
        isOpen={legalDialog !== null}
        title={
          legalDialog === 'terms'
            ? 'TryTrial Terms of Service'
            : 'TryTrial Privacy Policy'
        }
        onClose={() => setLegalDialog(null)}
        footer={
          <Button fullWidth size="md" onClick={() => setLegalDialog(null)}>
            Close
          </Button>
        }
      >
        <p>
          {legalDialog === 'terms'
            ? 'By creating a TryTrial player passport, you confirm that your player identity, trial metrics, and match highlights are accurate and owned by you. Verified club scouts receive trial eligibility signals only after email verification.'
            : 'TryTrial encrypts your credentials and restricts scout communications to verified academy directors. Your email address is used strictly for account verification, trial notifications, and security alerts.'}
        </p>
      </Modal>
    </>
  );
}
