import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { profileKeys } from './hooks/useOwnProfile';
import { createQueryClient } from './lib/queryClient';
import { apiClient, resetApiRefreshState } from './services/api';
import { authService } from './services/auth.service';
import { profileService } from './services/profile.service';
import {
  resetAuthSessionBootstrap,
  useAuthStore,
  type AuthSessionUser,
} from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type { OwnUserProfile } from './types/profile.types';

const mockUser: AuthSessionUser = {
  id: 'user-reg-1',
  userName: 'regression_striker',
  displayName: 'Regression Player',
  email: 'regression@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  hasPlayerProfile: true,
  activeClubMembership: null,
};

const mockProfile: OwnUserProfile = {
  id: 'user-reg-1',
  userName: 'regression_striker',
  displayName: 'Regression Player',
  phoneNo: '+91 9876543210',
  dateOfBirth: '2002-05-14',
  profileImage: null,
  bio: 'Box-to-box midfielder.',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T09:30:00.000Z',
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: {
      staleTime: 60_000,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  });
  return client;
}

function seedAuthenticatedSession(): void {
  useAuthStore.setState({
    accessToken: 'expired-or-valid-token',
    currentUser: mockUser,
    isAuthenticated: true,
    isRestoringSession: false,
  });
}

function getResponseRejectedHandler(): (err: unknown) => Promise<unknown> {
  const handlers = (
    apiClient.interceptors.response as unknown as {
      handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
    }
  ).handlers;
  return handlers[0].rejected;
}

function makeAxios401(url: string): AxiosError {
  return new AxiosError(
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
        error: { code: 'UNAUTHORIZED', message: 'Token expired' },
      },
    },
  );
}

describe('TryTrial Part 6 - Cross-Feature Regression & Security Boundaries', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetAuthSessionBootstrap();
    resetApiRefreshState();
    useAuthStore.getState().clearAuthSession();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('refreshes expired token via interceptor on profile 401 and clears session + redirects to /login when refresh fails during profile edit', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    const testClient = createTestQueryClient();
    testClient.setQueryData(profileKeys.own(), mockProfile);

    // 1. Verify 401 on /users/me/profile triggers refresh + retried request succeeds
    const refreshSpy = vi
      .spyOn(authService, 'refresh')
      .mockResolvedValueOnce({
        accessToken: 'rotated-access-token',
        expiresInSeconds: 900,
      });

    const retryRequestSpy = vi
      .spyOn(apiClient, 'request')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: mockProfile,
          meta: { requestId: 'r-prof-1', timestamp: '2026-12-28T10:00:00.000Z' },
        },
      });

    const rejectedHandler = getResponseRejectedHandler();
    await expect(
      rejectedHandler(makeAxios401('/users/me/profile')),
    ).resolves.toMatchObject({
      data: { data: mockProfile },
    });

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(retryRequestSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().accessToken).toBe('rotated-access-token');

    // 2. Render /profile, initiate edit, and simulate failed refresh on PATCH 401 -> clears session + redirects to /login
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );
    vi.spyOn(profileService, 'updateOwnProfile').mockImplementationOnce(
      async () => {
        await rejectedHandler(makeAxios401('/users/me/profile'));
        return mockProfile;
      },
    );
    refreshSpy.mockRejectedValueOnce(new Error('Refresh token revoked'));

    render(
      <QueryClientProvider client={testClient}>
        <MemoryRouter initialEntries={['/profile']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('link', { name: /edit profile/i }));
    await screen.findByRole('heading', { name: /^edit profile$/i });
    await user.clear(screen.getByLabelText(/display name/i));
    await user.type(screen.getByLabelText(/display name/i), 'Expired Edit');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(
      await screen.findByRole('heading', { name: /sign in to trytrial/i }),
    ).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('clears profile cache on logout from /profile and blocks protected access afterward', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();

    const { queryClient } = await import('./lib/queryClient');
    queryClient.setQueryData(profileKeys.own(), mockProfile);

    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValue(mockProfile);
    const logoutSpy = vi
      .spyOn(authService, 'logout')
      .mockResolvedValueOnce({ loggedOut: true });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/profile']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Regression Player' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /log out/i }));

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByRole('heading', { name: /sign in to trytrial/i }),
    ).toBeInTheDocument();
    expect(queryClient.getQueryData(profileKeys.own())).toBeUndefined();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('renders max-length unbroken username, long display name, and 500-char bio with word-wrapping classes', async () => {
    seedAuthenticatedSession();
    const longUserName = 'a'.repeat(50);
    const longDisplayName = 'Cristiano '.repeat(9).trim();
    const longBio = 'Scout note with unbroken_token_'.padEnd(500, 'x');

    const longProfile: OwnUserProfile = {
      ...mockProfile,
      userName: longUserName,
      displayName: longDisplayName,
      bio: longBio,
    };

    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      longProfile,
    );

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/profile']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const heading = await screen.findByRole('heading', {
      name: longDisplayName,
    });
    expect(heading.className).toContain('break-words');
    for (const handleEl of screen.getAllByText(`@${longUserName}`)) {
      expect(handleEl.className).toContain('break-all');
    }
    for (const bioEl of screen.getAllByText(longBio)) {
      expect(bioEl.className).toContain('break-words');
    }
  });
});
