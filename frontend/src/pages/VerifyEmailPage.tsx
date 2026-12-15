import { useEffect } from 'react';
import { AuthLayout } from '../components/auth/AuthLayout';
import { OTPVerificationForm } from '../components/auth/OTPVerificationForm';
import { useRegistrationFlow } from '../hooks/useRegistrationFlow';
import { useAuthStore } from '../store/auth.store';

export function VerifyEmailPage() {
  const splashCompleted = useAuthStore((state) => state.splashCompleted);
  const { syncVerificationStatusOnce } = useRegistrationFlow();

  useEffect(() => {
    if (!splashCompleted) return;
    void syncVerificationStatusOnce();
  }, [splashCompleted, syncVerificationStatusOnce]);

  return (
    <AuthLayout>
      <OTPVerificationForm />
    </AuthLayout>
  );
}
