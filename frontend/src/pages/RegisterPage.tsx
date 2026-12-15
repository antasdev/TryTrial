import { AuthLayout } from '../components/auth/AuthLayout';
import { RegistrationForm } from '../components/auth/RegistrationForm';

export function RegisterPage() {
  return (
    <AuthLayout>
      <RegistrationForm />
    </AuthLayout>
  );
}
