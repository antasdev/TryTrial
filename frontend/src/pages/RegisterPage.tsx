import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { RegistrationForm } from '../components/organisms/auth/RegistrationForm';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';

export function RegisterPage() {
  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <RegistrationForm />
    </AuthenticationTemplate>
  );
}
