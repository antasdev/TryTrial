import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError } from './services/api';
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

describe('TryTrial Google OAuth Frontend Flows', () => {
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

  it('renders Continue with Google button on LoginForm and initiates OAuth navigation on click', async () => {
    const user = userEvent.setup();
    const startGoogleSpy = vi
      .spyOn(authService, 'startGoogleAuth')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const googleButton = screen.getByRole('button', {
      name: /continue with google/i,
    });
    await user.click(googleButton);

    expect(startGoogleSpy).toHaveBeenCalledWith('/passport');
    expect(
      screen.getByRole('button', { name: /redirecting to google/i }),
    ).toBeDisabled();
  });

  it('renders Continue with Google button on RegistrationForm and initiates OAuth navigation', async () => {
    const user = userEvent.setup();
    const startGoogleSpy = vi
      .spyOn(authService, 'startGoogleAuth')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const googleButton = screen.getByRole('button', {
      name: /continue with google/i,
    });
    await user.click(googleButton);

    expect(startGoogleSpy).toHaveBeenCalledTimes(1);
  });

  it('displays safe mapped error messages on /login when redirected with ?oauthError', async () => {
    render(
      <MemoryRouter
        initialEntries={['/login?oauthError=GOOGLE_EMAIL_NOT_VERIFIED']}
      >
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/your google email address is not verified/i),
      ).toBeInTheDocument();
    });

    expect(screen.getByTestId('location-probe')).toHaveTextContent('/login');
    expect(screen.getByTestId('location-probe')).not.toHaveTextContent(
      'oauthError',
    );
  });

  it('completes GoogleAuthCallbackPage by restoring session via refresh + /auth/me and navigating to /passport', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-google-123; path=/';

    const refreshSpy = vi
      .spyOn(authService, 'refresh')
      .mockResolvedValueOnce({
        accessToken: 'google-access-jwt',
        expiresInSeconds: 900,
      });
    const meSpy = vi
      .spyOn(authService, 'getCurrentUser')
      .mockResolvedValueOnce({
        id: 'user-google-1',
        email: 'rahul@example.com',
        role: USER_ROLE.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        emailVerifiedAt: '2026-12-15T08:00:00.000Z',
        profile: {
          userName: 'rahul',
          displayName: 'Rahul Menon',
          profileImageUrl: null,
          location: null,
          showOnlineStatus: true,
        },
        hasPlayerProfile: false,
        activeClubMembership: null,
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
        <MemoryRouter initialEntries={['/auth/google/callback?redirect=%2Fpassport']}>
          <AppRoutes />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/passport',
      );
    });

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(meSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().accessToken).toBe('google-access-jwt');
  });

  it('redirects back to /login with error when GoogleAuthCallbackPage fails session restoration', async () => {
    vi.spyOn(authService, 'refresh').mockRejectedValueOnce(
      new Error('Refresh failed'),
    );
    document.cookie = 'XSRF-TOKEN=csrf-google-123; path=/';

    render(
      <MemoryRouter initialEntries={['/auth/google/callback']}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/login');
    });

    expect(
      screen.getByText(/google sign-in could not be completed/i),
    ).toBeInTheDocument();
  });
});
