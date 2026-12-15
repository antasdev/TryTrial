import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, AtSign, Mail, User } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useRegistrationFlow } from '../../hooks/useRegistrationFlow';
import {
  getTrialEligibilityText,
  registerFormSchema,
  type RegisterFormValues,
} from '../../schemas/auth.schemas';
import { Alert } from '../common/Alert';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { PasswordInput } from '../common/PasswordInput';
import { AuthCard } from './AuthCard';
import { AuthFooter } from './AuthFooter';
import { AuthHeader } from './AuthHeader';
import { GoogleAuthButton } from './GoogleAuthButton';
import { PasswordStrength } from './PasswordStrength';

export function RegistrationForm() {
  const { submitRegistration, isRegistering } = useRegistrationFlow();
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
      phoneNumber: '',
      dateOfBirth: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });

  const watchedPassword = useWatch({ control, name: 'password' }) ?? '';
  const watchedConfirmPassword =
    useWatch({ control, name: 'confirmPassword' }) ?? '';
  const watchedDob = useWatch({ control, name: 'dateOfBirth' }) ?? '';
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

  const eligibilityText = !errors.dateOfBirth
    ? getTrialEligibilityText(watchedDob)
    : null;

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
      <AuthCard>
        <AuthHeader
          title="CREATE PLAYER ACCOUNT"
          subtitle={
            <>
              Join{' '}
              <strong className="font-semibold text-white">
                48,000+ verified footballers
              </strong>{' '}
              and get scouted across India.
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
          className="mt-6 space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              id="userName"
              label="USER NAME"
              rightLabel="Handle"
              placeholder="rahul_striker9"
              autoComplete="username"
              leftAdornment={<span>@</span>}
              rightIcon={<AtSign className="h-3.5 w-3.5" aria-hidden="true" />}
              helperText="Unique athlete handle"
              error={errors.userName?.message}
              {...register('userName')}
            />

            <Input
              id="displayName"
              label="DISPLAY NAME"
              placeholder="Rahul Sharma"
              autoComplete="name"
              rightIcon={<User className="h-3.5 w-3.5" aria-hidden="true" />}
              helperText="Official name on TryTrial roster"
              error={errors.displayName?.message}
              {...register('displayName')}
            />
          </div>

          <Input
            id="email"
            type="email"
            label="EMAIL ADDRESS"
            placeholder="rahul.sharma@gmail.com"
            autoComplete="email"
            rightIcon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
            error={errors.email?.message}
            {...register('email')}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              id="phoneNumber"
              type="tel"
              label="PHONE NUMBER (OPTIONAL)"
              placeholder="98765 43210"
              autoComplete="tel"
              leftAdornment={<span className="text-zinc-300">+91</span>}
              helperText="For SMS trial notifications"
              error={errors.phoneNumber?.message}
              {...register('phoneNumber')}
            />

            <div className="space-y-1.5">
              <Input
                id="dateOfBirth"
                type="date"
                label="DATE OF BIRTH"
                max={new Date().toISOString().split('T')[0]}
                error={errors.dateOfBirth?.message}
                {...register('dateOfBirth')}
              />
              {eligibilityText ? (
                <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.06em] uppercase text-accent-bright">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-accent-bright"
                    aria-hidden="true"
                  />
                  <span>{eligibilityText}</span>
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-2.5">
              <PasswordInput
                id="password"
                placeholder="Athletic_Pro2026#"
                autoComplete="new-password"
                error={errors.password?.message}
                {...register('password')}
              />
              <PasswordStrength password={watchedPassword} />
            </div>

            <PasswordInput
              id="confirmPassword"
              label="CONFIRM PASSWORD"
              placeholder="Re-enter your password"
              autoComplete="new-password"
              error={errors.confirmPassword?.message}
              {...register('confirmPassword')}
            />
          </div>

          <div className="pt-1">
            <Checkbox
              id="acceptTerms"
              checked={watchedTerms}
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
            className="mt-2"
          >
            CREATE ACCOUNT
          </Button>

          <GoogleAuthButton
            disabled={isRegistering}
            onStart={() => setServerError(null)}
          />

          <AuthFooter
            promptText="Already registered?"
            linkLabel="LOG IN"
            linkTo="/login"
          />
        </form>
      </AuthCard>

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
