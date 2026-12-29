import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError, apiClient, readCookieValue } from './services/api';
import { authService } from './services/auth.service';
import { playerService } from './services/player.service';
import { resetAuthSessionBootstrap, useAuthStore } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';

function createTestQueryClient() {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { staleTime: 60_000, retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function LocationProbe() {
  const loc = useLocation();
  return (
    <div data-testid="location-probe">
      {loc.pathname}
      {loc.search}
    </div>
  );
}

describe('TryTrial Login, Session Management & Protected Routes', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    resetAuthSessionBootstrap();
    useAuthStore.getState().resetRegistrationFlow();
    useAuthStore.getState().clearAuthSession();
    useAuthStore.setState({
      splashCompleted: true,
      sessionInitialized: true,
      isRestoringSession: false,
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('validates empty fields and invalid email without calling login API', async () => {
    const user = userEvent.setup();
    const loginSpy = vi.spyOn(authService, 'login');

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(
      screen.getByRole('button', { name: /^sign in$/i }),
    );

    await waitFor(() => {
      expect(screen.getByText(/email is required\./i)).toBeInTheDocument();
      expect(screen.getByText(/password is required\./i)).toBeInTheDocument();
    });
    expect(loginSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/email address/i), 'not-an-email');
    await user.type(screen.getByLabelText(/^password\s*\*?$/i), 'Secret123!');
    await user.click(
      screen.getByRole('button', { name: /^sign in$/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/must be a valid email address\./i),
      ).toBeInTheDocument();
    });
    expect(loginSpy).not.toHaveBeenCalled();
  });

  it('logs in successfully, keeps accessToken in memory only, and redirects to requested protected route', async () => {
    const user = userEvent.setup();

    const loginSpy = vi.spyOn(authService, 'login').mockResolvedValueOnce({
      accessToken: 'jwt-access-token-1',
      expiresInSeconds: 900,
      user: {
        id: 'user-1',
        email: 'rahul.sharma@gmail.com',
        role: USER_ROLE.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        userName: 'rahul_striker9',
        displayName: 'Rahul Sharma',
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
    });

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/passport?view=trials']}>
          <AppRoutes />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Unauthenticated user was redirected to /login
    expect(
      screen.getByRole('heading', { name: /sign in to trytrial/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/player sign in/i)).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/email address/i),
      'rahul.sharma@gmail.com',
    );
    await user.type(
      screen.getByLabelText(/^password\s*\*?$/i),
      'Athletic_Pro2026#',
    );
    await user.click(
      screen.getByRole('button', { name: /^sign in$/i }),
    );

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledWith({
        email: 'rahul.sharma@gmail.com',
        password: 'Athletic_Pro2026#',
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 2,
          name: /account overview/i,
        }),
      ).toBeInTheDocument();
    });

    expect(
      await screen.findByText(/USER • No Player Profile/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/tryTrial player/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/create player profile/i)).not.toBeInTheDocument();

    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/passport?view=trials',
    );
    expect(screen.getByText(/rahul sharma/i)).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().accessToken).toBe('jwt-access-token-1');

    // Sensitive access token must never be stored in web storage
    expect(localStorage.getItem('trytrial-auth-flow')).toBeNull();
    expect(sessionStorage.getItem('trytrial-auth-flow') ?? '').not.toContain(
      'jwt-access-token-1',
    );
  });

  it('handles incorrect password, network error, loading state, and duplicate submit prevention', async () => {
    const user = userEvent.setup();

    let resolvePendingLogin!: (value: Awaited<ReturnType<typeof authService.login>>) => void;

    const loginSpy = vi
      .spyOn(authService, 'login')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: null,
          code: 'NETWORK_ERROR',
          message:
            'Unable to reach the TryTrial server. Check your connection and ensure the backend is running.',
          isNetworkError: true,
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePendingLogin = resolve;
          }),
      );

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.type(
      screen.getByLabelText(/email address/i),
      'rahul.sharma@gmail.com',
    );
    await user.type(
      screen.getByLabelText(/^password\s*\*?$/i),
      'WrongPassword1#',
    );

    const submitBtn = screen.getByRole('button', {
      name: /^sign in$/i,
    });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/invalid email or password\./i),
      ).toBeInTheDocument();
    });

    await user.click(submitBtn);
    await waitFor(() => {
      expect(
        screen.getByText(/unable to reach the trytrial server/i),
      ).toBeInTheDocument();
    });

    // Rapid double-click during in-flight request triggers only 1 call & disables controls
    await user.click(submitBtn);
    await user.click(submitBtn);
    expect(loginSpy).toHaveBeenCalledTimes(3);

    const loadingBtn = screen.getByRole('button', { name: /signing in\.\.\./i });
    expect(loadingBtn).toBeDisabled();
    expect(screen.getByLabelText(/email address/i)).toBeDisabled();

    await act(async () => {
      resolvePendingLogin({
        accessToken: 'jwt-2',
        expiresInSeconds: 900,
        user: {
          id: 'user-1',
          email: 'rahul.sharma@gmail.com',
          role: USER_ROLE.USER,
          status: ACCOUNT_STATUS.ACTIVE,
          userName: 'rahul_striker9',
          displayName: 'Rahul Sharma',
          hasPlayerProfile: false,
          activeClubMembership: null,
        },
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 2,
          name: /account overview/i,
        }),
      ).toBeInTheDocument();
    });
  });

  it('handles unverified account on login and routes to email verification recovery', async () => {
    const user = userEvent.setup();

    vi.spyOn(authService, 'login').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 403,
        code: 'ACCOUNT_NOT_VERIFIED',
        message: 'Please verify your email address before logging in.',
        isNetworkError: false,
      }),
    );

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.type(
      screen.getByLabelText(/email address/i),
      'pending@example.com',
    );
    await user.type(
      screen.getByLabelText(/^password\s*\*?$/i),
      'Athletic_Pro2026#',
    );
    await user.click(
      screen.getByRole('button', { name: /^sign in$/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/please verify your email address before logging in\./i),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: /verify your email now/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /verify your email/i }),
      ).toBeInTheDocument();
    });
    expect(useAuthStore.getState().pendingEmail).toBe('pending@example.com');
  });

  it('performs single-flight token refresh on concurrent 401s and clears session on failed refresh', async () => {
    useAuthStore.setState({
      accessToken: 'expired-token',
      isAuthenticated: true,
    });
    document.cookie = 'XSRF-TOKEN=csrf-secret-token-value-123456; path=/';

    expect(readCookieValue('XSRF-TOKEN')).toBe('csrf-secret-token-value-123456');

    const refreshSpy = vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
      accessToken: 'fresh-token-123',
      expiresInSeconds: 900,
    });

    const adapterSpy = vi.spyOn(apiClient, 'request').mockResolvedValue({
      data: {
        success: true,
        data: { id: 'user-1' },
        meta: { requestId: 'r1', timestamp: new Date().toISOString() },
      },
    });

    // Simulate two concurrent 401 responses hitting Axios response interceptor
    const responseHandler = (
      apiClient.interceptors.response as unknown as {
        handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
      }
    ).handlers[0].rejected;

    const make401 = (url: string) =>
      new AxiosError(
        'Unauthorized',
        'ERR_BAD_REQUEST',
        { headers: new AxiosHeaders(), url },
        {},
        {
          status: 401,
          statusText: 'Unauthorized',
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders(), url },
          data: {
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Expired' },
          },
        },
      );

    await Promise.all([
      responseHandler(make401('/auth/me')),
      responseHandler(make401('/auth/me')),
    ]);

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(adapterSpy).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().accessToken).toBe('fresh-token-123');

    // Failed refresh clears auth session cleanly
    refreshSpy.mockRejectedValueOnce(new Error('Refresh failed'));
    await expect(responseHandler(make401('/auth/me'))).rejects.toThrow();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('logs out via POST /auth/logout, clears auth state, and restores session after refresh cleanly in StrictMode', async () => {
    const user = userEvent.setup();

    document.cookie = 'XSRF-TOKEN=csrf-cookie-token-1234567890; path=/';

    const refreshSpy = vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
      accessToken: 'restored-access-token',
      expiresInSeconds: 900,
    });

    const meSpy = vi.spyOn(authService, 'getCurrentUser').mockResolvedValueOnce({
      id: 'user-1',
      email: 'rahul.sharma@gmail.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-14T10:00:00.000Z',
      profile: {
        userName: 'rahul_striker9',
        displayName: 'Rahul Sharma',
        profileImageUrl: null,
        location: null,
        showOnlineStatus: true,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });

    // Concurrent restoreSession calls (simulating StrictMode double-mount) invoke refresh once
    await Promise.all([
      useAuthStore.getState().restoreSession(),
      useAuthStore.getState().restoreSession(),
    ]);

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(meSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().accessToken).toBe('restored-access-token');

    const logoutSpy = vi
      .spyOn(authService, 'logout')
      .mockResolvedValueOnce({ loggedOut: true });

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    render(
      <StrictMode>
        <QueryClientProvider client={createTestQueryClient()}>
          <MemoryRouter initialEntries={['/passport']}>
            <AppRoutes />
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: /account overview/i,
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /log out/i }));

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /sign in to trytrial/i }),
      ).toBeInTheDocument();
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().currentUser).toBeNull();
  });
});
