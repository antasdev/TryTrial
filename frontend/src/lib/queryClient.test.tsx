import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ApiServiceError } from '../services/api';
import { authService } from '../services/auth.service';
import { resetAuthSessionBootstrap, useAuthStore } from '../store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from '../types/auth.types';
import { createQueryClient, queryClient, shouldRetryQuery } from './queryClient';

describe('TanStack Query Infrastructure & Auth Cache Lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie =
      'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    queryClient.clear();
    resetAuthSessionBootstrap();
    useAuthStore.getState().clearAuthSession();
    useAuthStore.setState({
      splashCompleted: true,
      sessionInitialized: true,
      isRestoringSession: false,
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    queryClient.clear();
    cleanup();
  });

  it('configures default staleTime, disables noisy refetching, and skips mutation retries', () => {
    const client = createQueryClient();
    const defaults = client.getDefaultOptions();

    expect(defaults.queries?.staleTime).toBe(60_000);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries?.refetchOnReconnect).toBe(false);
    expect(defaults.mutations?.retry).toBe(false);
  });

  it('does not retry auth/authz or ordinary client errors (400, 401, 403, 404, 409, 422, 429)', () => {
    const nonRetryableStatuses = [400, 401, 403, 404, 409, 422, 429];

    for (const statusCode of nonRetryableStatuses) {
      const apiError = new ApiServiceError({
        statusCode,
        code: 'CLIENT_OR_AUTH_ERROR',
        message: 'Non-retryable error',
        isNetworkError: false,
      });
      expect(shouldRetryQuery(0, apiError)).toBe(false);

      const axiosError = new AxiosError(
        'Request failed',
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          status: statusCode,
          statusText: 'Error',
          headers: {},
          config: { headers: new AxiosHeaders() },
          data: {},
        },
      );
      expect(shouldRetryQuery(0, axiosError)).toBe(false);
    }

    const unknownError = new ApiServiceError({
      statusCode: null,
      code: 'UNKNOWN_ERROR',
      message: 'Unexpected parse error',
      isNetworkError: false,
    });
    expect(shouldRetryQuery(0, unknownError)).toBe(false);
  });

  it('retries transient network and 5xx server errors at most twice', async () => {
    const networkError = new ApiServiceError({
      statusCode: null,
      code: 'NETWORK_ERROR',
      message: 'Network down',
      isNetworkError: true,
    });
    const serverError = new ApiServiceError({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Backend restarting',
      isNetworkError: false,
    });

    expect(shouldRetryQuery(0, networkError)).toBe(true);
    expect(shouldRetryQuery(1, networkError)).toBe(true);
    expect(shouldRetryQuery(2, networkError)).toBe(false);

    expect(shouldRetryQuery(0, serverError)).toBe(true);
    expect(shouldRetryQuery(1, serverError)).toBe(true);
    expect(shouldRetryQuery(2, serverError)).toBe(false);

    // Live QueryClient execution check with 0ms delay
    const testClient = createQueryClient();
    testClient.setDefaultOptions({
      queries: {
        ...testClient.getDefaultOptions().queries,
        retryDelay: 0,
      },
    });

    const queryFn = vi.fn().mockRejectedValue(serverError);

    function FailingProbe() {
      const { status } = useQuery({
        queryKey: ['infra-retry-probe'],
        queryFn,
      });
      return <div data-testid="probe-status">{status}</div>;
    }

    render(
      <QueryClientProvider client={testClient}>
        <FailingProbe />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-status')).toHaveTextContent('error');
    });
    // Initial attempt + 2 retries = 3 invocations
    expect(queryFn).toHaveBeenCalledTimes(3);
  });

  it('renders App inside QueryClientProvider and StrictMode cleanly without altering routing', async () => {
    render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </StrictMode>,
    );

    expect(
      await screen.findByRole('heading', { name: /create trytrial account/i }),
    ).toBeInTheDocument();
  });

  it('clears QueryClient cache on logout/auth failure while preserving it during normal session restore', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-valid; path=/';

    queryClient.setQueryData(['sample-protected-resource'], {
      ownerId: 'user-1',
    });

    vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
      accessToken: 'restored-jwt',
      expiresInSeconds: 900,
    });
    vi.spyOn(authService, 'getCurrentUser').mockResolvedValueOnce({
      id: 'user-1',
      email: 'user1@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-10T08:05:00.000Z',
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

    const restored = await useAuthStore.getState().restoreSession();
    expect(restored).toBe(true);
    // Normal session restoration must NOT wipe existing query cache
    expect(queryClient.getQueryData(['sample-protected-resource'])).toEqual({
      ownerId: 'user-1',
    });

    // Updating current user profile for the SAME user keeps cache intact
    useAuthStore.getState().setCurrentUserProfile({
      id: 'user-1',
      email: 'user1@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-10T08:05:00.000Z',
      profile: {
        userName: 'player_one',
        displayName: 'Player One Updated',
        profileImageUrl: null,
        location: 'Kochi',
        showOnlineStatus: true,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });
    expect(queryClient.getQueryData(['sample-protected-resource'])).toEqual({
      ownerId: 'user-1',
    });

    // Switching to another account via login or OAuth profile swap MUST clear old cache
    useAuthStore.getState().setAuthenticatedSession({
      accessToken: 'user2-jwt',
      expiresInSeconds: 900,
      user: {
        id: 'user-2',
        email: 'user2@example.com',
        role: USER_ROLE.USER,
        status: ACCOUNT_STATUS.ACTIVE,
        userName: 'player_two',
        displayName: 'Player Two',
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
    });
    expect(queryClient.getQueryData(['sample-protected-resource'])).toBeUndefined();

    queryClient.setQueryData(['sample-protected-resource'], {
      ownerId: 'user-2',
    });
    useAuthStore.getState().setCurrentUserProfile({
      id: 'user-3',
      email: 'user3@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-10T08:05:00.000Z',
      profile: {
        userName: 'player_three',
        displayName: 'Player Three',
        profileImageUrl: null,
        location: null,
        showOnlineStatus: true,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });
    expect(queryClient.getQueryData(['sample-protected-resource'])).toBeUndefined();

    // Logout / refresh-failure session clear MUST wipe cached queries
    queryClient.setQueryData(['sample-protected-resource'], {
      ownerId: 'user-2',
    });
    useAuthStore.getState().clearAuthSession();
    expect(queryClient.getQueryData(['sample-protected-resource'])).toBeUndefined();
  });
});
