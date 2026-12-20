import { ForgotPasswordForm } from '../components/organisms/auth/ForgotPasswordForm';
import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';

export function ForgotPasswordPage() {
  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <ForgotPasswordForm />
    </AuthenticationTemplate>
  );
}
