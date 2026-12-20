import { ResetPasswordForm } from '../components/organisms/auth/ResetPasswordForm';
import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';

export function ResetPasswordPage() {
  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <ResetPasswordForm />
    </AuthenticationTemplate>
  );
}
