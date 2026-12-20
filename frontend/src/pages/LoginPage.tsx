import { BrandingSection } from '../components/organisms/branding/BrandingSection';
import { LoginForm } from '../components/organisms/auth/LoginForm';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';

export function LoginPage() {
  return (
    <AuthenticationTemplate branding={<BrandingSection />}>
      <LoginForm />
    </AuthenticationTemplate>
  );
}
