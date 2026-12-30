import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import './App.css';
import { Loader } from './components/atoms/Loader';
import { SplashScreen } from './components/organisms/splash/SplashScreen';
import { CenteredStatusTemplate } from './components/templates/CenteredStatusTemplate';
import { AccountErasurePage } from './pages/AccountErasurePage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { GoogleAuthCallbackPage } from './pages/GoogleAuthCallbackPage';
import { LoginPage } from './pages/LoginPage';
import { PassportPage } from './pages/PassportPage';
import { ProfileManagePage } from './pages/ProfileManagePage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { useAuthStore } from './store/auth.store';
import { resolveSafePostLoginDestination } from './schemas/auth.schemas';
import { readCookieValue } from './services/api';
import { USER_ROLE } from './types/auth.types';

const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({
    default: m.AdminDashboardPage,
  })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/AdminUsersPage').then((m) => ({
    default: m.AdminUsersPage,
  })),
);
const OwnPlayerProfilePage = lazy(() =>
  import('./pages/OwnPlayerProfilePage').then((m) => ({
    default: m.OwnPlayerProfilePage,
  })),
);
const CreatePlayerProfilePage = lazy(() =>
  import('./pages/CreatePlayerProfilePage').then((m) => ({
    default: m.CreatePlayerProfilePage,
  })),
);
const EditPlayerProfilePage = lazy(() =>
  import('./pages/EditPlayerProfilePage').then((m) => ({
    default: m.EditPlayerProfilePage,
  })),
);
const DiscoverPlayersPage = lazy(() =>
  import('./pages/DiscoverPlayersPage').then((m) => ({
    default: m.DiscoverPlayersPage,
  })),
);
const PublicPlayerProfilePage = lazy(() =>
  import('./pages/PublicPlayerProfilePage').then((m) => ({
    default: m.PublicPlayerProfilePage,
  })),
);
const DiscoverClubsPage = lazy(() =>
  import('./pages/DiscoverClubsPage').then((m) => ({
    default: m.DiscoverClubsPage,
  })),
);
const ManagerApplicationPage = lazy(() =>
  import('./pages/ManagerApplicationPage').then((m) => ({
    default: m.ManagerApplicationPage,
  })),
);
const CreateClubPage = lazy(() =>
  import('./pages/CreateClubPage').then((m) => ({
    default: m.CreateClubPage,
  })),
);
const MyClubWorkspacePage = lazy(() =>
  import('./pages/MyClubWorkspacePage').then((m) => ({
    default: m.MyClubWorkspacePage,
  })),
);
const ClubDetailPage = lazy(() =>
  import('./pages/ClubDetailPage').then((m) => ({
    default: m.ClubDetailPage,
  })),
);
const ManageClubPage = lazy(() =>
  import('./pages/ManageClubPage').then((m) => ({
    default: m.ManageClubPage,
  })),
);
const AdminManagerApplicationsPage = lazy(() =>
  import('./pages/AdminManagerApplicationsPage').then((m) => ({
    default: m.AdminManagerApplicationsPage,
  })),
);

function SessionRestoreScreen() {
  return (
    <CenteredStatusTemplate>
      <Loader
        size="lg"
        label="Restoring your TryTrial session..."
        className="text-sm [&_svg]:text-accent-bright"
      />
    </CenteredStatusTemplate>
  );
}

function RouteLoadingScreen() {
  return (
    <CenteredStatusTemplate>
      <Loader
        size="lg"
        label="Loading page..."
        className="text-sm [&_svg]:text-accent-bright"
      />
    </CenteredStatusTemplate>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isRestoringSession = useAuthStore((state) => state.isRestoringSession);
  const erasureSession = useAuthStore((state) => state.erasureSession);

  if (isRestoringSession) {
    return <SessionRestoreScreen />;
  }

  if (!isAuthenticated) {
    if (erasureSession) {
      return <Navigate to="/account-erasure" replace />;
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isRestoringSession = useAuthStore((state) => state.isRestoringSession);
  const sessionInitialized = useAuthStore((state) => state.sessionInitialized);
  const currentUser = useAuthStore((state) => state.currentUser);

  const isPendingInitialRestore =
    !sessionInitialized && Boolean(readCookieValue('XSRF-TOKEN'));

  if (isRestoringSession || isPendingInitialRestore) {
    return <SessionRestoreScreen />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }

  if (currentUser?.role !== USER_ROLE.ADMIN) {
    return <Navigate to="/passport" replace />;
  }

  return <>{children}</>;
}

function PublicAuthRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isRestoringSession = useAuthStore((state) => state.isRestoringSession);

  if (isRestoringSession) {
    return <SessionRestoreScreen />;
  }

  if (isAuthenticated) {
    return (
      <Navigate to={resolveSafePostLoginDestination(location.state)} replace />
    );
  }

  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoadingScreen />}>
      <Routes>
      <Route
        path="/"
        element={
          <PublicAuthRoute>
            <RegisterPage />
          </PublicAuthRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicAuthRoute>
            <RegisterPage />
          </PublicAuthRoute>
        }
      />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        path="/login"
        element={
          <PublicAuthRoute>
            <LoginPage />
          </PublicAuthRoute>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <PublicAuthRoute>
            <ForgotPasswordPage />
          </PublicAuthRoute>
        }
      />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/account-erasure" element={<AccountErasurePage />} />
      <Route path="/auth/google/callback" element={<GoogleAuthCallbackPage />} />
      <Route
        path="/passport"
        element={
          <ProtectedRoute>
            <PassportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile/manage"
        element={
          <ProtectedRoute>
            <ProfileManagePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/players/profile"
        element={
          <ProtectedRoute>
            <OwnPlayerProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/players/profile/create"
        element={
          <ProtectedRoute>
            <CreatePlayerProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/players/profile/edit"
        element={
          <ProtectedRoute>
            <EditPlayerProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/players/discover"
        element={
          <ProtectedRoute>
            <DiscoverPlayersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/players/:userId"
        element={
          <ProtectedRoute>
            <PublicPlayerProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs"
        element={
          <ProtectedRoute>
            <DiscoverClubsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs/apply"
        element={
          <ProtectedRoute>
            <ManagerApplicationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs/create"
        element={
          <ProtectedRoute>
            <CreateClubPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs/my"
        element={
          <ProtectedRoute>
            <MyClubWorkspacePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs/:clubId/manage"
        element={
          <ProtectedRoute>
            <ManageClubPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clubs/:clubId"
        element={
          <ProtectedRoute>
            <ClubDetailPage />
          </ProtectedRoute>
        }
      />
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminDashboardPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/users"
        element={
          <AdminRoute>
            <AdminUsersPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/manager-applications"
        element={
          <AdminRoute>
            <AdminManagerApplicationsPage />
          </AdminRoute>
        }
      />
      <Route path="*" element={<Navigate to="/register" replace />} />
      </Routes>
    </Suspense>
  );
}

function App() {
  const splashCompleted = useAuthStore((state) => state.splashCompleted);
  const markSplashCompleted = useAuthStore(
    (state) => state.markSplashCompleted,
  );
  const restoreSession = useAuthStore((state) => state.restoreSession);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  return (
    <BrowserRouter>
      {!splashCompleted ? (
        <SplashScreen onComplete={markSplashCompleted} />
      ) : null}
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
