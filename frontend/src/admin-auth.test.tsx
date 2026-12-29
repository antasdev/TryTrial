import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { NON_ADMIN_LOGIN_ERROR } from './hooks/useAdminLoginFlow';
import { createQueryClient } from './lib/queryClient';
import { AdminLoginPage } from './pages/AdminLoginPage';
import {
  resolveSafeAdminDestination,
  resolveSafePostLoginDestination,
} from './schemas/auth.schemas';
import { ApiServiceError, apiClient } from './services/api';
import { authService } from './services/auth.service';
import { playerService } from './services/player.service';
import {
  resetAuthSessionBootstrap,
  useAuthStore,
} from './store/auth.store';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type CurrentUserResult,
  type LoginResult,
} from './types/auth.types';

function makeAuthResult(overrides?: {
  role?: typeof USER_ROLE.ADMIN | typeof USER_ROLE.USER;
  email?: string;
  userName?: string;
  displayName?: string;
}): LoginResult {
  const role = overrides?.role ?? USER_ROLE.ADMIN;
  return {
    accessToken: `access-token-${role.toLowerCase()}`,
    expiresInSeconds: 900,
    user: {
      id: role === USER_ROLE.ADMIN ? 'admin-user-1' : 'player-user-1',
      email:
        overrides?.email ??
        (role === USER_ROLE.ADMIN ? 'admin@trytrial.com' : 'player@trytrial.com'),
      role,
      status: ACCOUNT_STATUS.ACTIVE,
      userName:
        overrides?.userName ??
        (role === USER_ROLE.ADMIN ? 'platform_admin' : 'player_one'),
      displayName:
        overrides?.displayName ??
        (role === USER_ROLE.ADMIN ? 'Platform Admin' : 'Player One'),
      hasPlayerProfile: false,
      activeClubMembership: null,
    },
  };
}

function makeCurrentAdminResult(): CurrentUserResult {
  return {
    id: 'admin-user-1',
    email: 'admin@trytrial.com',
    role: USER_ROLE.ADMIN,
    status: ACCOUNT_STATUS.ACTIVE,
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    profile: {
      userName: 'platform_admin',
      displayName: 'Platform Admin',
      profileImageUrl: null,
      location: null,
      showOnlineStatus: true,
    },
    hasPlayerProfile: false,
    activeClubMembership: null,
  };
}

function createTestQueryClient() {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { staleTime: 60_000, retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function renderRoutes(initialEntries: string[]) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Admin authentication, route protection, and dashboard (Stage 3)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
    resetAuthSessionBootstrap();
    useAuthStore.setState({
      splashCompleted: true,
      sessionInitialized: true,
      isRestoringSession: false,
      accessToken: null,
      currentUser: null,
      isAuthenticated: false,
      erasureSession: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('/admin/login page', () => {
    it('renders dedicated admin login form without public registration or Google OAuth', () => {
      renderRoutes(['/admin/login']);

      expect(
        screen.getByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/administrator email/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /player sign in/i }),
      ).toHaveAttribute('href', '/login');
      expect(screen.queryByText(/continue with google/i)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: /create account/i }),
      ).not.toBeInTheDocument();
    });

    it('validates email and password using Zod before calling login API', async () => {
      const user = userEvent.setup();
      const loginSpy = vi.spyOn(authService, 'login');

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'not-an-email',
      );
      await user.click(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      );

      expect(
        await screen.findByText(/must be a valid email address/i),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/password is required/i),
      ).toBeInTheDocument();
      expect(loginSpy).not.toHaveBeenCalled();
    });

    it('displays API error banner when admin credentials are invalid', async () => {
      const user = userEvent.setup();
      vi.spyOn(authService, 'login').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
          isNetworkError: false,
        }),
      );

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'admin@trytrial.com',
      );
      await user.type(screen.getByLabelText(/^password/i), 'WrongPass123!');
      await user.click(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      );

      expect(
        await screen.findByText('Invalid email or password.'),
      ).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });

    it('shows loading state and prevents duplicate submissions while login is in flight', async () => {
      const user = userEvent.setup();
      let resolveLogin!: (value: LoginResult) => void;
      const loginPromise = new Promise<LoginResult>((resolve) => {
        resolveLogin = resolve;
      });
      const loginSpy = vi
        .spyOn(authService, 'login')
        .mockReturnValueOnce(loginPromise);

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'admin@trytrial.com',
      );
      await user.type(screen.getByLabelText(/^password/i), 'AdminPass123!');

      const submitBtn = screen.getByRole('button', {
        name: /sign in to admin portal/i,
      });

      await user.dblClick(submitBtn);

      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
      expect(screen.getByLabelText(/administrator email/i)).toBeDisabled();

      await act(async () => {
        resolveLogin(makeAuthResult({ role: USER_ROLE.ADMIN }));
      });

      expect(
        await screen.findByRole('heading', { name: /welcome, platform admin/i }),
      ).toBeInTheDocument();
    });

    it('authenticates ADMIN credentials and navigates to /admin dashboard', async () => {
      const user = userEvent.setup();
      const adminResult = makeAuthResult({
        role: USER_ROLE.ADMIN,
        email: 'chief.admin@trytrial.com',
        displayName: 'Chief Admin',
        userName: 'chief_admin',
      });
      const loginSpy = vi
        .spyOn(authService, 'login')
        .mockResolvedValueOnce(adminResult);

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'CHIEF.ADMIN@TRYTRIAL.COM',
      );
      await user.type(screen.getByLabelText(/^password/i), 'AdminPass123!');
      await user.click(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      );

      expect(loginSpy).toHaveBeenCalledWith({
        email: 'chief.admin@trytrial.com',
        password: 'AdminPass123!',
      });

      expect(
        await screen.findByRole('heading', { name: /welcome, chief admin/i }),
      ).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().currentUser?.role).toBe(USER_ROLE.ADMIN);
    });

    it('rejects non-admin USER login, clears auth state, calls logout(), and shows denial message', async () => {
      const user = userEvent.setup();
      vi.spyOn(authService, 'login').mockResolvedValueOnce(
        makeAuthResult({ role: USER_ROLE.USER }),
      );
      const logoutSpy = vi
        .spyOn(authService, 'logout')
        .mockResolvedValueOnce({ loggedOut: true });

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'player@trytrial.com',
      );
      await user.type(screen.getByLabelText(/^password/i), 'PlayerPass123!');
      await user.click(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      );

      expect(
        await screen.findByText(NON_ADMIN_LOGIN_ERROR),
      ).toBeInTheDocument();
      expect(logoutSpy).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().currentUser).toBeNull();
      expect(
        screen.queryByRole('heading', { name: /welcome,/i }),
      ).not.toBeInTheDocument();
    });

    it('keeps local state cleared and shows rejection message even if logout fails for USER login', async () => {
      const user = userEvent.setup();
      vi.spyOn(authService, 'login').mockResolvedValueOnce(
        makeAuthResult({ role: USER_ROLE.USER }),
      );
      vi.spyOn(authService, 'logout').mockRejectedValueOnce(
        new Error('Network error during logout'),
      );

      renderRoutes(['/admin/login']);

      await user.type(
        screen.getByLabelText(/administrator email/i),
        'player@trytrial.com',
      );
      await user.type(screen.getByLabelText(/^password/i), 'PlayerPass123!');
      await user.click(
        screen.getByRole('button', { name: /sign in to admin portal/i }),
      );

      expect(
        await screen.findByText(NON_ADMIN_LOGIN_ERROR),
      ).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().currentUser).toBeNull();
    });

    it('redirects already-authenticated ADMIN visiting /admin/login to /admin', async () => {
      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.ADMIN }));

      renderRoutes(['/admin/login']);

      expect(
        await screen.findByRole('heading', { name: /welcome, platform admin/i }),
      ).toBeInTheDocument();
    });

    it('keeps already-authenticated USER on /admin/login with clear message and Passport link without auto-logout', async () => {
      const logoutSpy = vi.spyOn(authService, 'logout');
      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.USER }));

      renderRoutes(['/admin/login']);

      expect(
        await screen.findByText(/standard player account and does not have administrator access/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /return to player passport/i }),
      ).toHaveAttribute('href', '/passport');
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().currentUser?.role).toBe(USER_ROLE.USER);
    });
  });

  describe('AdminRoute protection and session restoration', () => {
    it('redirects unauthenticated user visiting /admin to /admin/login', async () => {
      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
    });

    it('renders loading indicator while session restoration is in progress', () => {
      useAuthStore.setState({
        isRestoringSession: true,
        sessionInitialized: false,
      });

      renderRoutes(['/admin']);

      expect(
        screen.getByText(/restoring your trytrial session/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /admin sign in/i }),
      ).not.toBeInTheDocument();
    });

    it('redirects authenticated USER visiting /admin to /passport without logging them out', async () => {
      const logoutSpy = vi.spyOn(authService, 'logout');
      vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 404,
          code: 'PLAYER_PROFILE_NOT_FOUND',
          message: 'Player profile was not found.',
          isNetworkError: false,
        }),
      );
      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.USER }));

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <MemoryRouter initialEntries={['/admin']}>
            <Routes>
              <Route path="*" element={<AppRoutes />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(
        await screen.findByText(/player one/i),
      ).toBeInTheDocument();
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(
        screen.queryByRole('heading', { name: /welcome, player one/i }),
      ).not.toBeInTheDocument();
    });

    it('renders /admin when session restoration succeeds for an ADMIN user', async () => {
      document.cookie = 'XSRF-TOKEN=test-csrf-token; path=/';
      const adminResult = makeAuthResult({ role: USER_ROLE.ADMIN });
      const refreshSpy = vi
        .spyOn(authService, 'refresh')
        .mockResolvedValueOnce({
          accessToken: adminResult.accessToken,
          expiresInSeconds: adminResult.expiresInSeconds,
        });
      const meSpy = vi
        .spyOn(authService, 'getCurrentUser')
        .mockResolvedValueOnce(makeCurrentAdminResult());

      useAuthStore.setState({
        isRestoringSession: false,
        sessionInitialized: false,
        isAuthenticated: false,
        accessToken: null,
        currentUser: null,
      });

      await act(async () => {
        await useAuthStore.getState().restoreSession();
      });

      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(meSpy).toHaveBeenCalledTimes(1);

      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /welcome, platform admin/i }),
      ).toBeInTheDocument();
    });

    it('redirects /admin to /admin/login when session refresh fails', async () => {
      document.cookie = 'XSRF-TOKEN=test-csrf-token; path=/';
      const refreshSpy = vi
        .spyOn(authService, 'refresh')
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Refresh token expired.',
            isNetworkError: false,
          }),
        );

      useAuthStore.setState({
        isRestoringSession: false,
        sessionInitialized: false,
        isAuthenticated: false,
        accessToken: null,
        currentUser: null,
      });

      await act(async () => {
        await useAuthStore.getState().restoreSession();
      });

      expect(refreshSpy).toHaveBeenCalledTimes(1);

      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
    });
  });

  describe('AdminDashboardPage and logout flow', () => {
    it('displays admin identity, Dashboard nav, and active User Management link', async () => {
      useAuthStore.getState().setAuthenticatedSession(
        makeAuthResult({
          role: USER_ROLE.ADMIN,
          email: 'root@trytrial.com',
          displayName: 'Root Moderator',
          userName: 'root_mod',
        }),
      );

      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /welcome, root moderator/i }),
      ).toBeInTheDocument();
      expect(screen.getAllByText('root@trytrial.com').length).toBeGreaterThan(0);
      expect(screen.getAllByText('@root_mod').length).toBeGreaterThan(0);
      expect(screen.getAllByText('ADMIN').length).toBeGreaterThan(0);

      const userMgmtLinks = screen.getAllByRole('link', {
        name: /user management/i,
      });
      expect(userMgmtLinks.length).toBeGreaterThan(0);
      for (const link of userMgmtLinks) {
        expect(link).toHaveAttribute('href', '/admin/users');
      }
    });

    it('logs out admin, clears session, redirects to /admin/login, and blocks subsequent /admin visit', async () => {
      const user = userEvent.setup();
      const logoutSpy = vi
        .spyOn(authService, 'logout')
        .mockResolvedValueOnce({ loggedOut: true });
      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.ADMIN }));

      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /welcome, platform admin/i }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /log out/i }));

      await waitFor(() => {
        expect(logoutSpy).toHaveBeenCalledTimes(1);
        expect(
          screen.getByRole('heading', { name: /admin sign in/i }),
        ).toBeInTheDocument();
      });

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().currentUser).toBeNull();

      cleanup();
      renderRoutes(['/admin']);
      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
    });

    it('clears frontend state and redirects to /admin/login even when logout fails or times out', async () => {
      const user = userEvent.setup();
      const networkTimeoutError = new ApiServiceError({
        statusCode: null,
        code: 'NETWORK_ERROR',
        message: 'Request timed out.',
        isNetworkError: true,
      });
      const logoutSpy = vi
        .spyOn(authService, 'logout')
        .mockRejectedValueOnce(networkTimeoutError);

      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.ADMIN }));

      renderRoutes(['/admin']);

      expect(
        await screen.findByRole('heading', { name: /welcome, platform admin/i }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /log out/i }));

      await waitFor(() => {
        expect(logoutSpy).toHaveBeenCalledTimes(1);
        expect(
          screen.getByRole('heading', { name: /admin sign in/i }),
        ).toBeInTheDocument();
      });

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().currentUser).toBeNull();

      cleanup();
      renderRoutes(['/admin']);
      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
    });
  });

  describe('Security review coverage (USER rejection CSRF, redirects, session restoration, role trust)', () => {
    it('attaches X-CSRF-Token and withCredentials on authService.logout() when revoking a rejected USER login', async () => {
      const user = userEvent.setup();
      document.cookie = 'XSRF-TOKEN=csrf-secret-value; path=/';

      let capturedUrl: string | undefined;
      let capturedWithCredentials: boolean | undefined;
      let capturedCsrfHeader: unknown;

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        capturedUrl = config.url;
        capturedWithCredentials = config.withCredentials;
        capturedCsrfHeader = config.headers?.get?.('X-CSRF-Token');
        return {
          data: {
            success: true,
            data: { loggedOut: true },
            meta: { requestId: 'req-1', timestamp: '2026-01-01T00:00:00.000Z' },
          },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      };

      try {
        useAuthStore.setState({
          erasureSession: {
            erasureActionToken: 'keep-erasure-token',
            erasureRequestedAt: '2026-01-01T00:00:00.000Z',
            erasureScheduledAt: '2026-01-31T00:00:00.000Z',
            erasureStatus: 'PENDING',
            erasureCancelledAt: null,
            erasureCompletedAt: null,
            accountStatus: ACCOUNT_STATUS.INACTIVE,
          },
        });

        vi.spyOn(authService, 'login').mockResolvedValueOnce(
          makeAuthResult({ role: USER_ROLE.USER }),
        );

        renderRoutes(['/admin/login']);

        await user.type(
          screen.getByLabelText(/administrator email/i),
          'player@trytrial.com',
        );
        await user.type(screen.getByLabelText(/^password/i), 'PlayerPass123!');
        await user.click(
          screen.getByRole('button', { name: /sign in to admin portal/i }),
        );

        expect(
          await screen.findByText(NON_ADMIN_LOGIN_ERROR),
        ).toBeInTheDocument();

        expect(capturedUrl).toBe('/auth/logout');
        expect(capturedWithCredentials).toBe(true);
        expect(capturedCsrfHeader).toBe('csrf-secret-value');
        expect(useAuthStore.getState().isAuthenticated).toBe(false);
        expect(useAuthStore.getState().erasureSession?.erasureActionToken).toBe(
          'keep-erasure-token',
        );

        // Navigating to /admin immediately after rejection still blocks dashboard access
        cleanup();
        renderRoutes(['/admin']);
        expect(
          await screen.findByRole('heading', { name: /admin sign in/i }),
        ).toBeInTheDocument();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('rejects external, protocol-relative, backslash, non-admin, and malformed redirect destinations', () => {
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/admin/users', search: '?status=ACTIVE', hash: '#row-1' },
        }),
      ).toBe('/admin/users?status=ACTIVE#row-1');

      expect(
        resolveSafeAdminDestination({
          from: { pathname: 'https://evil.com/admin' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '//evil.com' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/admin/..//evil.com' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/admin\\evil' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/passport' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/administer' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/admin/../passport' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: '/admin/login/' },
        }),
      ).toBe('/admin');
      expect(
        resolveSafeAdminDestination({
          from: { pathname: 123, search: 456, hash: null },
        }),
      ).toBe('/admin');
      expect(resolveSafeAdminDestination('malformed-state')).toBe('/admin');

      expect(
        resolveSafePostLoginDestination({
          from: { pathname: '//evil.com' },
        }),
      ).toBe('/passport');
      expect(
        resolveSafePostLoginDestination({
          from: { pathname: '/profile', search: '?tab=bio' },
        }),
      ).toBe('/profile?tab=bio');
    });

    it('redirects authenticated ADMIN from /admin/login to valid /admin subroute and blocks unsafe state targets', async () => {
      useAuthStore
        .getState()
        .setAuthenticatedSession(makeAuthResult({ role: USER_ROLE.ADMIN }));

      render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/admin/login',
              state: {
                from: { pathname: '/admin/audit', search: '?page=2', hash: '#top' },
              },
            },
          ]}
        >
          <Routes>
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin/audit" element={<div>Admin Audit View</div>} />
            <Route path="/admin" element={<div>Admin Root View</div>} />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Admin Audit View')).toBeInTheDocument();

      cleanup();
      render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/admin/login',
              state: { from: { pathname: '//evil.com' } },
            },
          ]}
        >
          <Routes>
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin" element={<div>Admin Root View</div>} />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Admin Root View')).toBeInTheDocument();
    });

    it('holds AdminRoute behind loader when XSRF-TOKEN is present before initial restoreSession completes', () => {
      document.cookie = 'XSRF-TOKEN=pending-restore-token; path=/';
      useAuthStore.setState({
        isRestoringSession: false,
        sessionInitialized: false,
        isAuthenticated: false,
        currentUser: null,
      });

      renderRoutes(['/admin']);

      expect(
        screen.getByText(/restoring your trytrial session/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /welcome,/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /admin sign in/i }),
      ).not.toBeInTheDocument();
    });

    it('redirects restored USER session away from /admin to /passport without dashboard flash', async () => {
      document.cookie = 'XSRF-TOKEN=user-csrf-token; path=/';
      vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
        accessToken: 'user-restored-jwt',
        expiresInSeconds: 900,
      });
      vi.spyOn(authService, 'getCurrentUser').mockResolvedValueOnce({
        id: 'player-user-1',
        email: 'player@trytrial.com',
        role: USER_ROLE.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
        profile: {
          userName: 'player_one',
          displayName: 'Player One',
          profileImageUrl: null,
          location: null,
          showOnlineStatus: true,
        },
        hasPlayerProfile: false,
        activeClubMembership: null,
      });

      useAuthStore.setState({
        isRestoringSession: false,
        sessionInitialized: false,
        isAuthenticated: false,
        accessToken: null,
        currentUser: null,
      });

      await act(async () => {
        await useAuthStore.getState().restoreSession();
      });

      vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 404,
          code: 'PLAYER_PROFILE_NOT_FOUND',
          message: 'Player profile was not found.',
          isNetworkError: false,
        }),
      );

      renderRoutes(['/admin']);

      expect(await screen.findByText(/player one/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /welcome, player one/i }),
      ).not.toBeInTheDocument();
    });

    it('fails closed and resets loading state on network error, /me failure, missing cookie, or malformed restore payload', async () => {
      // 1. Network failure during refresh
      document.cookie = 'XSRF-TOKEN=test-csrf-token; path=/';
      vi.spyOn(authService, 'refresh').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: null,
          code: 'NETWORK_ERROR',
          message: 'Network down.',
          isNetworkError: true,
        }),
      );

      await act(async () => {
        const ok = await useAuthStore.getState().restoreSession();
        expect(ok).toBe(false);
      });
      expect(useAuthStore.getState().isRestoringSession).toBe(false);
      expect(useAuthStore.getState().sessionInitialized).toBe(true);
      expect(useAuthStore.getState().isAuthenticated).toBe(false);

      // 2. /me failure after refresh succeeds
      vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
        accessToken: 'temp-jwt',
        expiresInSeconds: 900,
      });
      vi.spyOn(authService, 'getCurrentUser').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Invalid token.',
          isNetworkError: false,
        }),
      );

      await act(async () => {
        const ok = await useAuthStore.getState().restoreSession();
        expect(ok).toBe(false);
      });
      expect(useAuthStore.getState().isRestoringSession).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);

      // 3. Malformed /me role payload
      vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
        accessToken: 'temp-jwt',
        expiresInSeconds: 900,
      });
      vi.spyOn(authService, 'getCurrentUser').mockResolvedValueOnce({
        ...makeCurrentAdminResult(),
        role: 'SUPERADMIN' as typeof USER_ROLE.ADMIN,
      });

      await act(async () => {
        const ok = await useAuthStore.getState().restoreSession();
        expect(ok).toBe(false);
      });
      expect(useAuthStore.getState().isRestoringSession).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().isAuthenticated).toBe(false);

      // 4. Missing XSRF-TOKEN cookie
      document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/';
      const refreshSpy = vi.spyOn(authService, 'refresh');
      refreshSpy.mockClear();
      await act(async () => {
        const ok = await useAuthStore.getState().restoreSession();
        expect(ok).toBe(false);
      });
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(useAuthStore.getState().isRestoringSession).toBe(false);

      renderRoutes(['/admin']);
      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
    });

    it('never trusts forged role, isAuthenticated, or accessToken persisted in sessionStorage', async () => {
      window.sessionStorage.setItem(
        'trytrial-auth-flow',
        JSON.stringify({
          state: {
            pendingEmail: 'forged@example.com',
            isAuthenticated: true,
            accessToken: 'forged-jwt',
            currentUser: {
              id: 'attacker-1',
              email: 'attacker@example.com',
              role: USER_ROLE.ADMIN,
              status: ACCOUNT_STATUS.ACTIVE,
              userName: 'attacker',
              displayName: 'Forged Admin',
              emailVerifiedAt: null,
              profileImageUrl: null,
              location: null,
              showOnlineStatus: true,
              hasPlayerProfile: false,
              activeClubMembership: null,
            },
          },
          version: 0,
        }),
      );

      await act(async () => {
        await useAuthStore.persist.rehydrate();
      });

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().currentUser).toBeNull();
      expect(useAuthStore.getState().pendingEmail).toBe('forged@example.com');

      renderRoutes(['/admin']);
      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /welcome, forged admin/i }),
      ).not.toBeInTheDocument();
    });
  });
});
