import { Navigate, useLocation } from 'react-router-dom';
import { Loader } from '../components/atoms/Loader';
import { AdminBrandingSection } from '../components/organisms/admin/AdminBrandingSection';
import { AdminLoginForm } from '../components/organisms/admin/AdminLoginForm';
import { AuthenticationTemplate } from '../components/templates/AuthenticationTemplate';
import { CenteredStatusTemplate } from '../components/templates/CenteredStatusTemplate';
import { resolveSafeAdminDestination } from '../schemas/auth.schemas';
import { readCookieValue } from '../services/api';
import { useAuthStore } from '../store/auth.store';
import { USER_ROLE } from '../types/auth.types';

export function AdminLoginPage() {
  const location = useLocation();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isRestoringSession = useAuthStore((state) => state.isRestoringSession);
  const sessionInitialized = useAuthStore((state) => state.sessionInitialized);
  const currentUser = useAuthStore((state) => state.currentUser);

  const isPendingInitialRestore =
    !sessionInitialized && Boolean(readCookieValue('XSRF-TOKEN'));

  if (isRestoringSession || isPendingInitialRestore) {
    return (
      <CenteredStatusTemplate>
        <Loader label="Checking administrator session..." />
      </CenteredStatusTemplate>
    );
  }

  if (isAuthenticated && currentUser?.role === USER_ROLE.ADMIN) {
    return (
      <Navigate to={resolveSafeAdminDestination(location.state)} replace />
    );
  }

  return (
    <AuthenticationTemplate branding={<AdminBrandingSection />}>
      <AdminLoginForm />
    </AuthenticationTemplate>
  );
}
