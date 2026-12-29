import { useCallback } from 'react';
import { AdminDashboardOverview } from '../components/organisms/admin/AdminDashboardOverview';
import { AdminHeader } from '../components/organisms/admin/AdminHeader';
import { AdminSidebar } from '../components/organisms/admin/AdminSidebar';
import { AdminPageTemplate } from '../components/templates/AdminPageTemplate';
import { useLoginFlow } from '../hooks/useLoginFlow';
import { useAuthStore } from '../store/auth.store';

export function AdminDashboardPage() {
  const currentUser = useAuthStore((state) => state.currentUser);
  const { logout, isLoggingOut } = useLoginFlow();

  const handleLogout = useCallback(async () => {
    await logout('/admin/login');
  }, [logout]);

  return (
    <AdminPageTemplate
      header={
        <AdminHeader
          currentUser={currentUser}
          isLoggingOut={isLoggingOut}
          onLogout={handleLogout}
        />
      }
      sidebar={<AdminSidebar currentUser={currentUser} />}
    >
      <AdminDashboardOverview currentUser={currentUser} />
    </AdminPageTemplate>
  );
}
