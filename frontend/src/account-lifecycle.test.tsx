import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { profileKeys } from './hooks/useOwnProfile';
import { createQueryClient, queryClient } from './lib/queryClient';
import { ApiServiceError, apiClient, resetApiRefreshState } from './services/api';
import { authService } from './services/auth.service';
import { profileService } from './services/profile.service';
import {
  resetAuthSessionBootstrap,
  useAuthStore,
  type AuthSessionUser,
} from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type { OwnUserProfile } from './types/profile.types';

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location-probe">
      {location.pathname}
      {location.search}
      {location.hash}
    </div>
  );
}

const mockUser: AuthSessionUser = {
  id: 'user-acct-1',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  email: 'rahul@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  hasPlayerProfile: false,
  activeClubMembership: null,
};

const mockProfile: OwnUserProfile = {
  id: 'user-acct-1',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  phoneNo: '+91 9876543210',
  dateOfBirth: '2002-05-14',
  profileImage: null,
  bio: 'Midfielder.',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  lastSeenAt: null,
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: {
      retry: false,
      gcTime: 0,
    },
    mutations: {
      retry: false,
    },
  });
  return client;
}

function seedAuthenticatedSession(): void {
  useAuthStore.setState({
    accessToken: 'active-jwt-token',
    currentUser: mockUser,
    isAuthenticated: true,
    isRestoringSession: false,
    sessionInitialized: true,
    erasureSession: null,
  });
}

function renderRoutes(initialRoute: string, client: QueryClient = queryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TryTrial Account Deactivation & 30-Day Erasure Lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    queryClient.clear();
    resetAuthSessionBootstrap();
    resetApiRefreshState();
    useAuthStore.getState().clearErasureSession();
    useAuthStore.getState().clearAccountDeactivatedNotice();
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
    vi.restoreAllMocks();
  });

  describe('Account Deactivation', () => {
    it('requires confirmation, prevents duplicate submits, clears auth & cache, and redirects to /login', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      queryClient.setQueryData(profileKeys.own(), mockProfile);
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      let resolveDeactivate!: (value: { status: 'INACTIVE' }) => void;
      const deactivateSpy = vi
        .spyOn(profileService, 'deactivateOwnAccount')
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveDeactivate = resolve;
            }),
        );

      renderRoutes('/profile/manage', queryClient);

      const deactivateTrigger = await screen.findByRole('button', {
        name: /deactivate account/i,
      });
      await user.click(deactivateTrigger);

      // Modal confirmation required; no API call yet
      expect(
        screen.getByRole('dialog'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/sole active manager of an active club/i),
      ).toBeInTheDocument();
      expect(deactivateSpy).not.toHaveBeenCalled();

      const confirmBtn = screen.getByRole('button', {
        name: /confirm deactivation/i,
      });
      await user.click(confirmBtn);
      await user.click(confirmBtn);

      expect(deactivateSpy).toHaveBeenCalledTimes(1);
      expect(
        await screen.findByRole('button', { name: /deactivating\.\.\./i }),
      ).toBeDisabled();
      expect(
        screen.getByRole('button', { name: /keep account active/i }),
      ).toBeDisabled();

      resolveDeactivate({ status: ACCOUNT_STATUS.INACTIVE });

      expect(
        await screen.findByRole('heading', { name: /sign in to trytrial/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/your trytrial account has been deactivated/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/login');
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(queryClient.getQueryData(profileKeys.own())).toBeUndefined();
    });

    it('surfaces 422 sole-manager business restriction error inside confirmation modal without logging out', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );
      vi.spyOn(profileService, 'deactivateOwnAccount').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 422,
          code: 'INVALID_MEMBERSHIP_STATE',
          message:
            'Transfer manager responsibility or deactivate your club before deactivating your account.',
          isNetworkError: false,
        }),
      );

      renderRoutes('/profile/manage', createTestQueryClient());

      await user.click(
        await screen.findByRole('button', { name: /deactivate account/i }),
      );
      await user.click(
        screen.getByRole('button', { name: /confirm deactivation/i }),
      );

      expect(
        await screen.findByText(
          /transfer manager responsibility or deactivate your club/i,
        ),
      ).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
    });
  });

  describe('Request Account Erasure (30-Day Grace Period)', () => {
    it('explains 30-day policy, requires checkbox confirmation, handles 202, clears auth, keeps token strictly in memory, and opens /account-erasure', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      queryClient.setQueryData(profileKeys.own(), mockProfile);
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      const secretToken = 'opaque_erasure_secret_token_987654';
      const erasureSpy = vi
        .spyOn(profileService, 'requestAccountErasure')
        .mockResolvedValueOnce({
          status: ACCOUNT_STATUS.INACTIVE,
          erasureStatus: 'PENDING',
          erasureRequestedAt: '2026-12-29T10:00:00.000Z',
          erasureScheduledAt: '2027-01-28T10:00:00.000Z',
          erasureActionToken: secretToken,
        });

      renderRoutes('/profile/manage', queryClient);

      await user.click(
        await screen.findByRole('button', { name: /request erasure/i }),
      );

      const confirmBtn = screen.getByRole('button', {
        name: /confirm erasure request/i,
      });
      expect(confirmBtn).toBeDisabled();
      expect(erasureSpy).not.toHaveBeenCalled();

      await user.click(
        screen.getByLabelText(/i understand my account will become inactive/i),
      );
      expect(confirmBtn).toBeEnabled();

      await user.click(confirmBtn);

      await waitFor(() => {
        expect(erasureSpy).toHaveBeenCalledTimes(1);
      });

      expect(
        await screen.findByRole('heading', { name: /account erasure status/i }),
      ).toBeInTheDocument();
      expect(screen.getByText('ERASURE PENDING')).toBeInTheDocument();
      expect(screen.getByText('29 Dec 2026, 10:00 UTC')).toBeInTheDocument();
      expect(screen.getByText('28 Jan 2027, 10:00 UTC')).toBeInTheDocument();

      // Token must NEVER appear in DOM, URL, localStorage, or sessionStorage
      expect(screen.queryByText(secretToken)).not.toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/account-erasure',
      );
      expect(screen.getByTestId('location-probe').textContent).not.toContain(
        secretToken,
      );
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.getItem('trytrial-auth-flow') ?? '').not.toContain(
        secretToken,
      );

      // Auth session & profile cache cleared
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(queryClient.getQueryData(profileKeys.own())).toBeUndefined();
      expect(useAuthStore.getState().erasureSession?.erasureActionToken).toBe(
        secretToken,
      );
    });
  });

  describe('Erasure Status Retrieval & Cancellation', () => {
    it('retrieves status via POST body, skips refresh interceptor on 401 VERIFICATION_TOKEN_INVALID, and shows sign-in recovery', async () => {
      const user = userEvent.setup();
      const token = 'erasure_status_token_abcdef123456';
      useAuthStore.setState({
        erasureSession: {
          erasureActionToken: token,
          erasureRequestedAt: '2026-12-29T10:00:00.000Z',
          erasureScheduledAt: '2027-01-28T10:00:00.000Z',
          erasureStatus: 'PENDING',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
          accountStatus: ACCOUNT_STATUS.INACTIVE,
        },
      });

      const refreshSpy = vi.spyOn(authService, 'refresh');
      const statusSpy = vi
        .spyOn(profileService, 'getAccountErasureStatus')
        .mockResolvedValueOnce({
          erasureStatus: 'PENDING',
          erasureRequestedAt: '2026-12-29T10:00:00.000Z',
          erasureScheduledAt: '2027-01-28T10:00:00.000Z',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
        })
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 401,
            code: 'VERIFICATION_TOKEN_INVALID',
            message: 'Verification token is invalid, expired, or has already been used.',
            isNetworkError: false,
          }),
        );

      renderRoutes('/account-erasure', createTestQueryClient());

      await user.click(screen.getByRole('button', { name: /refresh status/i }));

      await waitFor(() => {
        expect(statusSpy).toHaveBeenCalledWith({ erasureActionToken: token });
      });
      expect(
        await screen.findByText(/latest erasure status loaded from server/i),
      ).toBeInTheDocument();

      // Confirm 401 on /users/me/erasure-request/status does NOT trigger auth refresh interceptor
      const rejectedHandler = (
        apiClient.interceptors.response as unknown as {
          handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
        }
      ).handlers[0].rejected;
      const axios401 = new AxiosError(
        'Unauthorized',
        'ERR_BAD_REQUEST',
        { headers: new AxiosHeaders(), url: '/users/me/erasure-request/status' },
        {},
        {
          status: 401,
          statusText: 'Unauthorized',
          headers: new AxiosHeaders(),
          config: {
            headers: new AxiosHeaders(),
            url: '/users/me/erasure-request/status',
          },
          data: {
            success: false,
            error: { code: 'VERIFICATION_TOKEN_INVALID', message: 'Expired' },
          },
        },
      );
      await expect(rejectedHandler(axios401)).rejects.toBe(axios401);
      expect(refreshSpy).not.toHaveBeenCalled();

      // Expired / invalid token transitions cleanly to Sign In recovery (no raw email lookup)
      await user.click(screen.getByRole('button', { name: /refresh status/i }));
      expect(
        await screen.findByRole('link', {
          name: /sign in to check erasure status/i,
        }),
      ).toHaveAttribute('href', '/login');
      expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
      expect(
        useAuthStore.getState().erasureSession?.erasureActionToken,
      ).toBeNull();
    });

    it('cancels pending erasure cleanly when accountStatus becomes ACTIVE and clears single-use token', async () => {
      const user = userEvent.setup();
      const token = 'erasure_cancel_active_token_123456';
      useAuthStore.setState({
        erasureSession: {
          erasureActionToken: token,
          erasureRequestedAt: '2026-12-29T10:00:00.000Z',
          erasureScheduledAt: '2099-01-28T10:00:00.000Z',
          erasureStatus: 'PENDING',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
          accountStatus: ACCOUNT_STATUS.INACTIVE,
        },
      });

      const cancelSpy = vi
        .spyOn(profileService, 'cancelAccountErasure')
        .mockResolvedValueOnce({
          erasureStatus: 'CANCELLED',
          erasureCancelledAt: '2026-12-29T10:15:00.000Z',
          accountStatus: ACCOUNT_STATUS.ACTIVE,
        });

      renderRoutes('/account-erasure', createTestQueryClient());

      await user.click(
        screen.getByRole('button', { name: /cancel erasure request/i }),
      );
      expect(cancelSpy).not.toHaveBeenCalled();

      await user.click(
        screen.getByRole('button', { name: /confirm cancellation/i }),
      );

      await waitFor(() => {
        expect(cancelSpy).toHaveBeenCalledWith({ erasureActionToken: token });
      });

      expect(
        await screen.findByText(/account erasure cancelled and access restored/i),
      ).toBeInTheDocument();
      expect(
        useAuthStore.getState().erasureSession?.erasureActionToken,
      ).toBeNull();

      await user.click(
        screen.getByRole('link', { name: /continue to sign in/i }),
      );
      expect(
        await screen.findByRole('heading', { name: /sign in to trytrial/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/pending account erasure request was cancelled/i),
      ).toBeInTheDocument();
    });

    it('keeps BLOCKED account notice when cancellation returns accountStatus BLOCKED', async () => {
      const user = userEvent.setup();
      const token = 'erasure_cancel_blocked_token_123456';
      useAuthStore.setState({
        erasureSession: {
          erasureActionToken: token,
          erasureRequestedAt: '2026-12-29T10:00:00.000Z',
          erasureScheduledAt: '2099-01-28T10:00:00.000Z',
          erasureStatus: 'PENDING',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
          accountStatus: ACCOUNT_STATUS.INACTIVE,
        },
      });

      vi.spyOn(profileService, 'cancelAccountErasure').mockResolvedValueOnce({
        erasureStatus: 'CANCELLED',
        erasureCancelledAt: '2026-12-29T10:15:00.000Z',
        accountStatus: ACCOUNT_STATUS.BLOCKED,
      });

      renderRoutes('/account-erasure', createTestQueryClient());

      await user.click(
        screen.getByRole('button', { name: /cancel erasure request/i }),
      );
      await user.click(
        screen.getByRole('button', { name: /confirm cancellation/i }),
      );

      expect(
        await screen.findByText(
          /erasure cancelled — account remains administratively blocked/i,
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/access restored/i),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /back to sign in/i }),
      ).toHaveAttribute('href', '/login');
    });

    it('handles ERASURE_CANCELLATION_EXPIRED cleanly without claiming cancellation succeeded', async () => {
      const user = userEvent.setup();
      const token = 'erasure_expired_token_123456';
      useAuthStore.setState({
        erasureSession: {
          erasureActionToken: token,
          erasureRequestedAt: '2026-12-01T10:00:00.000Z',
          erasureScheduledAt: '2099-01-01T10:00:00.000Z',
          erasureStatus: 'PENDING',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
          accountStatus: ACCOUNT_STATUS.INACTIVE,
        },
      });

      vi.spyOn(profileService, 'cancelAccountErasure').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 409,
          code: 'ERASURE_CANCELLATION_EXPIRED',
          message:
            'Account erasure grace period has expired or erasure is no longer cancellable.',
          isNetworkError: false,
        }),
      );

      renderRoutes('/account-erasure', createTestQueryClient());

      await user.click(
        screen.getByRole('button', { name: /cancel erasure request/i }),
      );
      await user.click(
        screen.getByRole('button', { name: /confirm cancellation/i }),
      );

      expect(
        await screen.findByText(
          /account erasure grace period has expired or erasure is no longer cancellable/i,
        ),
      ).toBeInTheDocument();
      expect(
        useAuthStore.getState().erasureSession?.erasureActionToken,
      ).toBeNull();
    });
  });

  describe('Login ACCOUNT_ERASURE_PENDING Handling', () => {
    it('extracts scoped erasureActionToken from login 403 ACCOUNT_ERASURE_PENDING error, hides token, and redirects to /account-erasure', async () => {
      const user = userEvent.setup();
      const pendingToken = 'login_recovery_erasure_token_9999';

      vi.spyOn(authService, 'login').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 403,
          code: 'ACCOUNT_ERASURE_PENDING',
          message: 'Account erasure is pending during the 30-day grace period.',
          details: {
            erasureRequestedAt: '2026-12-20T10:00:00.000Z',
            erasureScheduledAt: '2099-01-19T10:00:00.000Z',
            erasureActionToken: pendingToken,
          },
          isNetworkError: false,
        }),
      );

      const statusSpy = vi
        .spyOn(profileService, 'getAccountErasureStatus')
        .mockResolvedValueOnce({
          erasureStatus: 'PENDING',
          erasureRequestedAt: '2026-12-20T10:00:00.000Z',
          erasureScheduledAt: '2099-01-19T10:00:00.000Z',
          erasureCancelledAt: null,
          erasureCompletedAt: null,
        });

      renderRoutes('/login', createTestQueryClient());

      await user.type(
        screen.getByLabelText(/email address/i),
        'rahul@trytrial.in',
      );
      await user.type(
        screen.getByLabelText(/^password\s*\*?$/i),
        'Athletic_Pro2026#',
      );
      await user.click(screen.getByRole('button', { name: /^sign in$/i }));

      expect(
        await screen.findByRole('heading', { name: /account erasure status/i }),
      ).toBeInTheDocument();
      expect(screen.getByText('20 Dec 2026, 10:00 UTC')).toBeInTheDocument();
      expect(screen.getByText('19 Jan 2099, 10:00 UTC')).toBeInTheDocument();
      expect(screen.queryByText(pendingToken)).not.toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/account-erasure',
      );

      await user.click(screen.getByRole('button', { name: /refresh status/i }));
      await waitFor(() => {
        expect(statusSpy).toHaveBeenCalledWith({
          erasureActionToken: pendingToken,
        });
      });
    });
  });
});
