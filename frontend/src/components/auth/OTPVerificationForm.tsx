import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useRegistrationFlow } from '../../hooks/useRegistrationFlow';
import { maskEmail, verifyOtpFormSchema } from '../../schemas/auth.schemas';
import { Alert } from '../common/Alert';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Loader } from '../common/Loader';
import { AuthCard } from './AuthCard';
import { AuthFooter } from './AuthFooter';
import { AuthHeader } from './AuthHeader';
import { OTPInput, type OTPInputHandle } from './OTPInput';

const OTP_LENGTH = 6;
const POST_VERIFY_REDIRECT_MS = 2500;

function formatSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function OTPVerificationForm() {
  const navigate = useNavigate();
  const otpInputRef = useRef<OTPInputHandle | null>(null);

  const {
    pendingEmail,
    otpSentOnRegister,
    emailVerifiedAt,
    isVerified,
    isVerifying,
    isResending,
    isSyncingStatus,
    resendCooldownRemainingSeconds,
    otpRemainingSeconds,
    hasOtpExpiry,
    verifyError,
    verifyInfo,
    setVerifyError,
    submitOtpVerification,
    requestResendOtp,
    resetRegistrationFlow,
  } = useRegistrationFlow();

  const [otpValue, setOtpValue] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [useDifferentEmail, setUseDifferentEmail] = useState(false);

  const activeEmail =
    !useDifferentEmail && pendingEmail
      ? pendingEmail
      : manualEmail.trim().toLowerCase();
  const maskedActiveEmail = activeEmail ? maskEmail(activeEmail) : '';
  const isOtpExpired = hasOtpExpiry && otpRemainingSeconds === 0;

  useEffect(() => {
    if (!isVerified) return;
    const timer = window.setTimeout(() => {
      const targetEmail = activeEmail;
      resetRegistrationFlow();
      navigate('/login', {
        replace: true,
        state: {
          emailVerified: true,
          verifiedEmail: targetEmail,
        },
      });
    }, POST_VERIFY_REDIRECT_MS);

    return () => window.clearTimeout(timer);
  }, [activeEmail, isVerified, navigate, resetRegistrationFlow]);

  const handleOtpChange = (nextOtp: string): void => {
    setOtpValue(nextOtp);
    setVerifyError(null);
  };

  const handleVerifySubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (!activeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(activeEmail)) {
      setVerifyError('Please enter a valid registered email address.');
      return;
    }

    const parsed = verifyOtpFormSchema.safeParse({ otp: otpValue });
    if (!parsed.success) {
      setVerifyError(
        parsed.error.issues[0]?.message ??
          'Enter the 6-digit numeric verification code.',
      );
      return;
    }

    await submitOtpVerification(parsed.data.otp, activeEmail);
  };

  const handleResend = async (): Promise<void> => {
    if (resendCooldownRemainingSeconds > 0 || isResending || isVerifying) {
      return;
    }
    if (!activeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(activeEmail)) {
      setVerifyError('Please enter a valid registered email address first.');
      return;
    }

    const ok = await requestResendOtp(activeEmail);
    if (ok) {
      setOtpValue('');
      otpInputRef.current?.focusFirst();
    }
  };

  if (isVerified) {
    return (
      <AuthCard tone="success">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/35 bg-success/10 px-3 py-1 text-[10px] font-semibold tracking-[0.14em] uppercase text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            PASSPORT VERIFIED
          </span>
          <span className="text-[10px] font-semibold tracking-[0.14em] uppercase text-text-muted">
            STEP 02/02 COMPLETE
          </span>
        </div>

        <div className="mt-6 flex flex-col items-start space-y-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-button border border-success/30 bg-success/10 text-emerald-400">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight text-text-primary">
            EMAIL VERIFIED &amp; ACCOUNT ACTIVE
          </h2>
          <p className="text-sm leading-relaxed text-text-secondary">
            Your TryTrial player passport for{' '}
            <strong className="font-semibold text-text-primary">
              {maskedActiveEmail || 'your account'}
            </strong>{' '}
            is now verified and ready. Redirecting you to sign in with your
            credentials...
          </p>
          {emailVerifiedAt ? (
            <p className="text-[11px] text-text-muted">
              Verified at {new Date(emailVerifiedAt).toLocaleString()}
            </p>
          ) : null}
        </div>

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Link
            to="/login"
            state={{ emailVerified: true, verifiedEmail: activeEmail }}
            onClick={() => resetRegistrationFlow()}
            className="flex flex-1 items-center justify-center gap-2 rounded-button bg-gradient-to-r from-accent-start to-accent-end px-5 py-3.5 text-xs font-bold tracking-[0.14em] uppercase text-text-primary shadow-accent transition-all duration-[var(--duration-fast)] hover:brightness-110"
          >
            <span>PROCEED TO LOGIN</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          <Link
            to="/register"
            onClick={() => resetRegistrationFlow()}
            className="flex items-center justify-center rounded-button border border-white/10 bg-bg-input px-4 py-3.5 text-xs font-semibold uppercase tracking-wider text-zinc-300 transition-colors duration-[var(--duration-fast)] hover:border-white/25 hover:text-text-primary"
          >
            Register Another
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <AuthHeader
        title="VERIFY YOUR EMAIL"
        subtitle={
          !useDifferentEmail && pendingEmail ? (
            <>
              We sent a 6-digit verification code to{' '}
              <strong className="font-semibold text-white">
                {maskEmail(pendingEmail)}
              </strong>
              .
            </>
          ) : (
            'Enter your registered email and the 6-digit verification code.'
          )
        }
        badgeText="STEP 02/02"
      />

      {isSyncingStatus ? (
        <div className="mt-4">
          <Loader
            size="sm"
            label="Checking verification status..."
            className="[&_svg]:text-accent-bright"
          />
        </div>
      ) : null}

      {!otpSentOnRegister && !verifyInfo && !verifyError ? (
        <Alert variant="warning" className="mt-5">
          Your account was created, but the initial OTP email could not be
          delivered immediately. Click{' '}
          <strong className="text-white">Resend Verification Code</strong> below
          to receive a fresh OTP.
        </Alert>
      ) : null}

      {verifyInfo ? (
        <Alert variant="success" className="mt-5">
          {verifyInfo}
        </Alert>
      ) : null}

      {verifyError ? (
        <Alert id="verify-otp-error" variant="error" className="mt-5">
          {verifyError}
        </Alert>
      ) : null}

      <form onSubmit={handleVerifySubmit} noValidate className="mt-6 space-y-5">
        {!pendingEmail || useDifferentEmail ? (
          <Input
            id="verify-email-input"
            type="email"
            label="REGISTERED EMAIL ADDRESS"
            placeholder="rahul.sharma@gmail.com"
            value={manualEmail}
            disabled={isVerifying}
            onChange={(e) => {
              setManualEmail(e.target.value);
              setVerifyError(null);
            }}
            rightIcon={<Mail className="h-3.5 w-3.5" aria-hidden="true" />}
            rightLabel={
              pendingEmail && useDifferentEmail ? (
                <button
                  type="button"
                  onClick={() => {
                    setUseDifferentEmail(false);
                    setVerifyError(null);
                  }}
                  className="cursor-pointer font-medium text-zinc-400 hover:text-white"
                >
                  Use {maskEmail(pendingEmail)}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setManualEmail(pendingEmail);
                setUseDifferentEmail(true);
                setVerifyError(null);
              }}
              className="cursor-pointer text-[11px] font-medium text-zinc-400 underline underline-offset-2 hover:text-white"
            >
              Change email address
            </button>
          </div>
        )}

        <OTPInput
          ref={otpInputRef}
          length={OTP_LENGTH}
          value={otpValue}
          onChange={handleOtpChange}
          disabled={isVerifying}
          hasError={Boolean(verifyError)}
          errorId="verify-otp-error"
          rightAdornment={
            otpRemainingSeconds > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary">
                <Clock className="h-3 w-3 text-accent-bright" aria-hidden="true" />
                Expires in {formatSeconds(otpRemainingSeconds)}
              </span>
            ) : isOtpExpired ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Code expired — resend below
              </span>
            ) : null
          }
        />

        <Button
          type="submit"
          fullWidth
          disabled={otpValue.length !== OTP_LENGTH}
          isLoading={isVerifying}
          loadingText="VERIFYING CODE..."
          rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          VERIFY EMAIL
        </Button>
      </form>

      <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-border-subtle pt-5 sm:flex-row">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleResend}
          disabled={resendCooldownRemainingSeconds > 0 || isVerifying}
          isLoading={isResending}
          loadingText={
            resendCooldownRemainingSeconds > 0
              ? `Resend OTP in ${resendCooldownRemainingSeconds}s`
              : 'Resending...'
          }
          leftIcon={
            <RefreshCw className="h-3.5 w-3.5 text-accent-bright" aria-hidden="true" />
          }
          className="px-1 font-semibold"
        >
          {resendCooldownRemainingSeconds > 0
            ? `Resend OTP in ${resendCooldownRemainingSeconds}s`
            : 'Resend Verification Code'}
        </Button>

        <Link
          to="/register"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Registration</span>
        </Link>
      </div>

      <AuthFooter verificationText="ENCRYPTED ONE-TIME PASSCODE VERIFICATION" />
    </AuthCard>
  );
}
