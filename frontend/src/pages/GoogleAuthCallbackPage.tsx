import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleCallbackStatusCard } from '../components/organisms/auth/GoogleCallbackStatusCard';
import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';
import { useAuthStore } from '../store/auth.store';

function resolveSafeRedirectTarget(rawTarget: string | null): string {
  if (
    rawTarget &&
    rawTarget.startsWith('/') &&
    !rawTarget.startsWith('//') &&
    rawTarget !== '/login' &&
    rawTarget !== '/register' &&
    rawTarget !== '/verify-email' &&
    rawTarget !== '/forgot-password' &&
    rawTarget !== '/reset-password' &&
    rawTarget !== '/auth/google/callback'
  ) {
    return rawTarget;
  }

  return '/passport';
}

export function GoogleAuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const restoreSession = useAuthStore((state) => state.restoreSession);
  const resetRegistrationFlow = useAuthStore(
    (state) => state.resetRegistrationFlow,
  );

  const oauthError = searchParams.get('oauthError');
  const redirectParam = searchParams.get('redirect');

  useEffect(() => {
    let active = true;

    async function completeGoogleSignIn(): Promise<void> {
      if (oauthError) {
        navigate(`/login?oauthError=${encodeURIComponent(oauthError)}`, {
          replace: true,
        });
        return;
      }

      const restored = await restoreSession();
      if (!active) {
        return;
      }

      if (restored) {
        resetRegistrationFlow();
        navigate(resolveSafeRedirectTarget(redirectParam), { replace: true });
        return;
      }

      navigate('/login?oauthError=GOOGLE_AUTH_FAILED', { replace: true });
    }

    void completeGoogleSignIn();

    return () => {
      active = false;
    };
  }, [
    navigate,
    oauthError,
    redirectParam,
    resetRegistrationFlow,
    restoreSession,
  ]);

  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <GoogleCallbackStatusCard />
    </AuthenticationTemplate>
  );
}
