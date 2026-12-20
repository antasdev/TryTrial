import { useEffect } from 'react';
import { OTPVerificationForm } from '../components/organisms/auth/OTPVerificationForm';
import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';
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
    <AuthenticationTemplate branding={<BrandingSection />}>
      <OTPVerificationForm />
    </AuthenticationTemplate>
  );
}
