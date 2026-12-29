import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { adminUsersService } from './services/adminUsers.service';
import { ApiServiceError } from './services/api';
import { playerService } from './services/player.service';
import { authService } from './services/auth.service';
import {
  resetAuthSessionBootstrap,
  useAuthStore,
} from './store/auth.store';
import type {
  AdminListUsersResult,
  AdminUserSummaryItem,
} from './types/adminUsers.types';
import {
  ACCOUNT_STATUS,
  USER_ROLE,
  type LoginResult,
} from './types/auth.types';

const CURRENT_ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const ACTIVE_USER_ID = '00000000-0000-4000-8000-000000000010';
const BLOCKED_USER_ID = '00000000-0000-4000-8000-000000000011';
const INACTIVE_USER_ID = '00000000-0000-4000-8000-000000000012';
const NULL_PROFILE_USER_ID = '00000000-0000-4000-8000-000000000013';

function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

function seedSession(role: typeof USER_ROLE.ADMIN | typeof USER_ROLE.USER): void {
  const result: LoginResult = {
    accessToken: `jwt-${role.toLowerCase()}`,
    expiresInSeconds: 900,
    user: {
      id: role === USER_ROLE.ADMIN ? CURRENT_ADMIN_ID : ACTIVE_USER_ID,
      email:
        role === USER_ROLE.ADMIN ? 'admin@trytrial.com' : 'player@trytrial.com',
      role,
      status: ACCOUNT_STATUS.ACTIVE,
      userName: role === USER_ROLE.ADMIN ? 'chief_admin' : 'player_one',
      displayName: role === USER_ROLE.ADMIN ? 'Chief Admin' : 'Player One',
      hasPlayerProfile: false,
      activeClubMembership: null,
    },
  };
  useAuthStore.getState().setAuthenticatedSession(result);
}

function makeUsersFixture(): AdminUserSummaryItem[] {
  return [
    {
      id: CURRENT_ADMIN_ID,
      email: 'admin@trytrial.com',
      role: USER_ROLE.ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-10-01T10:00:00.000Z',
      blockedAt: null,
      blockedBy: null,
      createdAt: '2026-10-01T09:00:00.000Z',
      profile: {
        userName: 'chief_admin',
        displayName: 'Chief Admin',
      },
    },
    {
      id: OTHER_ADMIN_ID,
      email: 'sec.admin@trytrial.com',
      role: USER_ROLE.ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-10-02T10:00:00.000Z',
      blockedAt: null,
      blockedBy: null,
      createdAt: '2026-10-02T09:00:00.000Z',
      profile: {
        userName: 'sec_admin',
        displayName: 'Security Admin',
      },
    },
    {
      id: ACTIVE_USER_ID,
      email: 'rahul@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-10-03T10:00:00.000Z',
      blockedAt: null,
      blockedBy: null,
      createdAt: '2026-10-03T09:00:00.000Z',
      profile: {
        userName: 'rahul_kerala',
        displayName: 'Rahul Menon',
      },
    },
    {
      id: BLOCKED_USER_ID,
      email: 'blocked@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.BLOCKED,
      emailVerifiedAt: '2026-10-04T10:00:00.000Z',
      blockedAt: '2026-10-10T10:00:00.000Z',
      blockedBy: CURRENT_ADMIN_ID,
      createdAt: '2026-10-04T09:00:00.000Z',
      profile: {
        userName: 'blocked_player',
        displayName: 'Blocked Player',
      },
    },
    {
      id: INACTIVE_USER_ID,
      email: 'inactive@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.INACTIVE,
      emailVerifiedAt: '2026-10-05T10:00:00.000Z',
      blockedAt: null,
      blockedBy: null,
      createdAt: '2026-10-05T09:00:00.000Z',
      profile: {
        userName: 'inactive_player',
        displayName: 'Inactive Player',
      },
    },
    {
      id: NULL_PROFILE_USER_ID,
      email: 'noprofile@example.com',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      blockedAt: null,
      blockedBy: null,
      createdAt: '2026-10-06T09:00:00.000Z',
      profile: null,
    },
  ];
}

function makeListResponse(
  items: AdminUserSummaryItem[],
  overrides?: Partial<AdminListUsersResult['pagination']>,
): AdminListUsersResult {
  return {
    items,
    pagination: {
      page: 1,
      limit: 20,
      totalItems: items.length,
      totalPages: items.length === 0 ? 0 : 1,
      hasNextPage: false,
      hasPreviousPage: false,
      ...overrides,
    },
  };
}

function renderAdminUsers(initialEntries: string[] = ['/admin/users']) {
  const client = createTestQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Admin User Management (Stage 4)', () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('Authorization and route protection (/admin/users)', () => {
    it('redirects unauthenticated visitor from /admin/users to /admin/login without fetching users', async () => {
      const listSpy = vi.spyOn(adminUsersService, 'listUsers');

      renderAdminUsers(['/admin/users']);

      expect(
        await screen.findByRole('heading', { name: /admin sign in/i }),
      ).toBeInTheDocument();
      expect(listSpy).not.toHaveBeenCalled();
    });

    it('redirects authenticated USER from /admin/users to /passport without calling admin API', async () => {
      const listSpy = vi.spyOn(adminUsersService, 'listUsers');
      vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 404,
          code: 'PLAYER_PROFILE_NOT_FOUND',
          message: 'Player profile was not found.',
          isNetworkError: false,
        }),
      );
      seedSession(USER_ROLE.USER);

      renderAdminUsers(['/admin/users']);

      expect(await screen.findByText(/player one/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: /user management/i }),
      ).not.toBeInTheDocument();
      expect(listSpy).not.toHaveBeenCalled();
    });

    it('grants access after restoring ADMIN session via /auth/refresh and /auth/me', async () => {
      document.cookie = 'XSRF-TOKEN=admin-csrf; path=/';
      vi.spyOn(authService, 'refresh').mockResolvedValueOnce({
        accessToken: 'restored-admin-jwt',
        expiresInSeconds: 900,
      });
      vi.spyOn(authService, 'getCurrentUser').mockResolvedValueOnce({
        id: CURRENT_ADMIN_ID,
        email: 'admin@trytrial.com',
        role: USER_ROLE.ADMIN,
        status: ACCOUNT_STATUS.ACTIVE,
        emailVerifiedAt: '2026-10-01T10:00:00.000Z',
        profile: {
          userName: 'chief_admin',
          displayName: 'Chief Admin',
          profileImageUrl: null,
          location: null,
          showOnlineStatus: true,
        },
        hasPlayerProfile: false,
        activeClubMembership: null,
      });
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValueOnce(
        makeListResponse(makeUsersFixture()),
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

      renderAdminUsers(['/admin/users']);

      expect(
        await screen.findByRole('heading', { name: /user management/i }),
      ).toBeInTheDocument();
      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();
    });
  });

  describe('User listing, loading, empty, and error states', () => {
    it('renders backend user summaries, fallbacks for null profiles, and email verification badges', async () => {
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValueOnce(
        makeListResponse(makeUsersFixture()),
      );

      renderAdminUsers(['/admin/users']);

      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();
      expect(screen.getByText('@rahul_kerala')).toBeInTheDocument();
      expect(screen.getByText('rahul@example.com')).toBeInTheDocument();

      // Null profile fallback & pending email verification badge
      const table = screen.getByRole('table');
      expect(within(table).getByText('Unnamed user')).toBeInTheDocument();
      expect(within(table).getByText('No profile handle')).toBeInTheDocument();
      expect(
        within(table).getByText('noprofile@example.com'),
      ).toBeInTheDocument();
      expect(
        within(table).getByText('PENDING_VERIFICATION'),
      ).toBeInTheDocument();
      expect(within(table).getByText('Pending')).toBeInTheDocument();
      expect(within(table).getAllByText('Verified').length).toBeGreaterThan(
        0,
      );
    });

    it('shows initial loading indicator while fetching users', () => {
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockReturnValueOnce(
        new Promise(() => {}),
      );

      renderAdminUsers(['/admin/users']);

      expect(screen.getByText(/loading users/i)).toBeInTheDocument();
    });

    it('shows empty state when zero users exist', async () => {
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValueOnce(
        makeListResponse([]),
      );

      renderAdminUsers(['/admin/users']);

      expect(await screen.findByText('No users found.')).toBeInTheDocument();
    });

    it('displays API error state and supports Retry refetch', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      const listSpy = vi
        .spyOn(adminUsersService, 'listUsers')
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 500,
            code: 'SERVER_ERROR',
            message: 'Unable to fetch registered users.',
            isNetworkError: false,
          }),
        )
        .mockResolvedValueOnce(makeListResponse(makeUsersFixture()));

      renderAdminUsers(['/admin/users']);

      expect(
        await screen.findByText('Unable to fetch registered users.'),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /retry/i }));

      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('Server-side search, filters, sorting, and pagination', () => {
    it('debounces search input, sends q on page 1, resets pagination, and clears search cleanly', async () => {
      seedSession(USER_ROLE.ADMIN);
      const listSpy = vi
        .spyOn(adminUsersService, 'listUsers')
        .mockImplementation(async (params) => {
          if (params.q === 'rahul') {
            return makeListResponse([makeUsersFixture()[2]]);
          }
          if (params.page === 2) {
            return makeListResponse([makeUsersFixture()[3]], {
              page: 2,
              limit: 20,
              totalItems: 25,
              totalPages: 2,
              hasNextPage: false,
              hasPreviousPage: true,
            });
          }
          return makeListResponse(makeUsersFixture(), {
            page: 1,
            limit: 20,
            totalItems: 25,
            totalPages: 2,
            hasNextPage: true,
            hasPreviousPage: false,
          });
        });

      renderAdminUsers(['/admin/users']);

      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();

      // Move to page 2 first so we can verify search resets page -> 1
      fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
      expect(await screen.findByText('Blocked Player')).toBeInTheDocument();
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      );

      const searchInput = screen.getByLabelText(/search users/i);

      vi.useFakeTimers();
      fireEvent.change(searchInput, { target: { value: 'rah' } });
      fireEvent.change(searchInput, { target: { value: 'rahul' } });

      // Debounce should prevent intermediate 'rah' request
      expect(listSpy).toHaveBeenCalledTimes(2);

      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      vi.useRealTimers();

      await waitFor(() => {
        expect(listSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            page: 1,
            q: 'rahul',
          }),
        );
      });

      // Clear search restores unfiltered list
      fireEvent.click(screen.getByRole('button', { name: /clear search/i }));

      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            page: 1,
            q: '',
          }),
        );
      });
    });

    it('applies role, status, combined filters, resets page to 1, and clears filters on Reset', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      const listSpy = vi
        .spyOn(adminUsersService, 'listUsers')
        .mockImplementation(async (params) => {
          if (params.role === 'USER' && params.status === 'BLOCKED') {
            return makeListResponse([]);
          }
          return makeListResponse(makeUsersFixture(), {
            page: params.page,
            limit: params.limit,
            totalItems: 40,
            totalPages: 2,
            hasNextPage: params.page < 2,
            hasPreviousPage: params.page > 1,
          });
        });

      renderAdminUsers(['/admin/users']);

      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();

      // Navigate to page 2
      await user.click(screen.getByRole('button', { name: /^next$/i }));
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 2 }),
        );
      });

      // Role filter resets to page 1
      await user.selectOptions(screen.getByLabelText(/role filter/i), 'USER');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, role: 'USER' }),
        );
      });

      // Combined status filter (segmented pill) returns empty state with Clear Filters CTA
      const statusGroup = screen.getByRole('group', { name: /status filter/i });
      const allPill = within(statusGroup).getByRole('button', { name: 'ALL' });
      const blockedPill = within(statusGroup).getByRole('button', {
        name: 'BLOCKED',
      });
      expect(allPill).toHaveAttribute('aria-pressed', 'true');

      await user.click(blockedPill);
      expect(blockedPill).toHaveAttribute('aria-pressed', 'true');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            page: 1,
            role: 'USER',
            status: 'BLOCKED',
          }),
        );
      });
      expect(await screen.findByText('No users found.')).toBeInTheDocument();

      // Clear Filters restores default parameters and ALL status pill selection
      await user.click(screen.getByRole('button', { name: /clear filters/i }));
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            page: 1,
            role: '',
            status: '',
            q: '',
          }),
        );
      });
    });

    it('sends server-side sorting fields (createdAt, status, role) and asc/desc order', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      const listSpy = vi
        .spyOn(adminUsersService, 'listUsers')
        .mockResolvedValue(makeListResponse(makeUsersFixture()));

      renderAdminUsers(['/admin/users']);
      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText(/sort field/i), 'status');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ sortBy: 'status', sortOrder: 'desc' }),
        );
      });

      await user.selectOptions(screen.getByLabelText(/sort field/i), 'role');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ sortBy: 'role', sortOrder: 'desc' }),
        );
      });

      await user.selectOptions(screen.getByLabelText(/sort direction/i), 'asc');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ sortBy: 'role', sortOrder: 'asc' }),
        );
      });

      await user.selectOptions(
        screen.getByLabelText(/sort field/i),
        'createdAt',
      );
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ sortBy: 'createdAt', sortOrder: 'asc' }),
        );
      });
    });

    it('supports pagination controls, boundary disabling, page-size limit (<= 50), and zero-result metadata', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      const listSpy = vi
        .spyOn(adminUsersService, 'listUsers')
        .mockImplementation(async (params) => {
          if (params.limit === 50) {
            return makeListResponse([], {
              page: 1,
              limit: 50,
              totalItems: 0,
              totalPages: 0,
              hasNextPage: false,
              hasPreviousPage: false,
            });
          }
          return makeListResponse([makeUsersFixture()[2]], {
            page: params.page,
            limit: params.limit,
            totalItems: 25,
            totalPages: 2,
            hasNextPage: params.page < 2,
            hasPreviousPage: params.page > 1,
          });
        });

      renderAdminUsers(['/admin/users']);
      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();
      expect(screen.getByText(/25 total registered/i)).toBeInTheDocument();

      const prevBtn = screen.getByRole('button', { name: /^previous$/i });
      const nextBtn = screen.getByRole('button', { name: /^next$/i });
      expect(prevBtn).toBeDisabled();
      expect(nextBtn).not.toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Page 2' }));
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 2, limit: 20 }),
        );
      });
      expect(prevBtn).not.toBeDisabled();
      expect(nextBtn).toBeDisabled();

      await user.click(prevBtn);
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, limit: 20 }),
        );
      });

      // Change limit to 50 (backend maximum) and verify empty pagination state
      const rowsSelect = screen.getByLabelText(/users per page/i);
      expect(
        Array.from((rowsSelect as HTMLSelectElement).options).every(
          (opt) => Number(opt.value) <= 50,
        ),
      ).toBe(true);

      await user.selectOptions(rowsSelect, '50');
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ page: 1, limit: 50 }),
        );
      });
      expect(await screen.findByText('No users found.')).toBeInTheDocument();
    });
  });

  describe('User suspension workflow', () => {
    it('shows Suspend only for eligible USER accounts (not ADMIN, self, or already BLOCKED)', async () => {
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValueOnce(
        makeListResponse(makeUsersFixture()),
      );

      renderAdminUsers(['/admin/users']);
      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();

      const table = screen.getByRole('table');
      const selfRow = within(table)
        .getByText('admin@trytrial.com')
        .closest('tr')!;
      expect(
        within(selfRow).queryByRole('button', { name: /suspend/i }),
      ).not.toBeInTheDocument();
      expect(within(selfRow).getByText('You')).toBeInTheDocument();

      const otherAdminRow = within(table)
        .getByText('sec.admin@trytrial.com')
        .closest('tr')!;
      expect(
        within(otherAdminRow).queryByRole('button', { name: /suspend/i }),
      ).not.toBeInTheDocument();

      const blockedRow = within(table)
        .getByText('blocked@example.com')
        .closest('tr')!;
      expect(
        within(blockedRow).queryByRole('button', { name: /suspend/i }),
      ).not.toBeInTheDocument();

      const activeUserRow = within(table)
        .getByText('rahul@example.com')
        .closest('tr')!;
      expect(
        within(activeUserRow).getByRole('button', { name: /suspend/i }),
      ).toBeInTheDocument();
    });

    it('opens confirmation dialog, validates reason <= 500 chars, cancels cleanly, and suspends on confirm', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);

      let isSuspended = false;
      vi.spyOn(adminUsersService, 'listUsers').mockImplementation(async () => {
        const fixtures = makeUsersFixture();
        if (isSuspended) {
          fixtures[2] = {
            ...fixtures[2],
            status: ACCOUNT_STATUS.BLOCKED,
            blockedAt: '2026-10-12T10:00:00.000Z',
            blockedBy: CURRENT_ADMIN_ID,
          };
        }
        return makeListResponse(fixtures);
      });

      const suspendSpy = vi
        .spyOn(adminUsersService, 'suspendUser')
        .mockImplementation(async (userId) => {
          isSuspended = true;
          return {
            userId,
            status: ACCOUNT_STATUS.BLOCKED,
            blockedAt: '2026-10-12T10:00:00.000Z',
            blockedBy: CURRENT_ADMIN_ID,
          };
        });

      renderAdminUsers(['/admin/users']);
      expect(await screen.findByText('Rahul Menon')).toBeInTheDocument();

      const activeUserRow = screen
        .getByText('rahul@example.com')
        .closest('tr')!;
      await user.click(
        within(activeUserRow).getByRole('button', { name: /suspend/i }),
      );

      expect(
        screen.getByRole('dialog', { name: /suspend user account/i }),
      ).toBeInTheDocument();
      expect(suspendSpy).not.toHaveBeenCalled();

      // Cancel closes without calling API
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));
      expect(
        screen.queryByRole('dialog', { name: /suspend user account/i }),
      ).not.toBeInTheDocument();
      expect(suspendSpy).not.toHaveBeenCalled();

      // Reopen and test reason > 500 validation
      await user.click(
        within(activeUserRow).getByRole('button', { name: /suspend/i }),
      );
      const reasonInput = screen.getByLabelText(/reason/i);
      fireEvent.change(reasonInput, { target: { value: 'a'.repeat(501) } });
      await user.click(
        screen.getByRole('button', { name: /confirm suspend/i }),
      );

      expect(
        await screen.findByText(/must not exceed 500 characters/i),
      ).toBeInTheDocument();
      expect(suspendSpy).not.toHaveBeenCalled();

      // Enter valid reason and confirm
      fireEvent.change(reasonInput, {
        target: { value: '  Repeated policy violation  ' },
      });
      await user.click(
        screen.getByRole('button', { name: /confirm suspend/i }),
      );

      await waitFor(() => {
        expect(suspendSpy).toHaveBeenCalledWith(ACTIVE_USER_ID, {
          reason: 'Repeated policy violation',
        });
      });

      expect(
        await screen.findByText(/user rahul@example.com has been suspended/i),
      ).toBeInTheDocument();

      const updatedRow = screen
        .getByText('rahul@example.com')
        .closest('tr')!;
      await waitFor(() => {
        expect(within(updatedRow).getByText('BLOCKED')).toBeInTheDocument();
      });
    });

    it('keeps dialog open on failure and prevents duplicate suspension clicks while in flight', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValue(
        makeListResponse(makeUsersFixture()),
      );

      let rejectSuspend!: (err: ApiServiceError) => void;
      const suspendSpy = vi
        .spyOn(adminUsersService, 'suspendUser')
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectSuspend = reject;
            }),
        );

      renderAdminUsers(['/admin/users']);
      const activeUserRow = (
        await screen.findByText('rahul@example.com')
      ).closest('tr')!;
      await user.click(
        within(activeUserRow).getByRole('button', { name: /suspend/i }),
      );

      const confirmBtn = screen.getByRole('button', {
        name: /confirm suspend/i,
      });
      await user.dblClick(confirmBtn);

      expect(suspendSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /suspending/i })).toBeDisabled();

      await act(async () => {
        rejectSuspend(
          new ApiServiceError({
            statusCode: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Session revocation service unavailable.',
            isNetworkError: false,
          }),
        );
      });

      expect(
        await screen.findByText('Session revocation service unavailable.'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('dialog', { name: /suspend user account/i }),
      ).toBeInTheDocument();
    });
  });

  describe('User reactivation workflow', () => {
    it('shows Reactivate only for eligible BLOCKED/INACTIVE USER accounts (not ADMIN, self, or ACTIVE)', async () => {
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValueOnce(
        makeListResponse(makeUsersFixture()),
      );

      renderAdminUsers(['/admin/users']);
      expect(await screen.findByText('Blocked Player')).toBeInTheDocument();

      const table = screen.getByRole('table');
      const selfRow = within(table)
        .getByText('admin@trytrial.com')
        .closest('tr')!;
      expect(
        within(selfRow).queryByRole('button', { name: /reactivate/i }),
      ).not.toBeInTheDocument();

      const otherAdminRow = within(table)
        .getByText('sec.admin@trytrial.com')
        .closest('tr')!;
      expect(
        within(otherAdminRow).queryByRole('button', { name: /reactivate/i }),
      ).not.toBeInTheDocument();

      const activeRow = within(table)
        .getByText('rahul@example.com')
        .closest('tr')!;
      expect(
        within(activeRow).queryByRole('button', { name: /reactivate/i }),
      ).not.toBeInTheDocument();

      const blockedRow = within(table)
        .getByText('blocked@example.com')
        .closest('tr')!;
      expect(
        within(blockedRow).getByRole('button', { name: /reactivate/i }),
      ).toBeInTheDocument();

      const inactiveRow = within(table)
        .getByText('inactive@example.com')
        .closest('tr')!;
      expect(
        within(inactiveRow).getByRole('button', { name: /reactivate/i }),
      ).toBeInTheDocument();
    });

    it('cancels without API request, prevents duplicate submissions, and reactivates user cleanly', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);

      let reactivated = false;
      vi.spyOn(adminUsersService, 'listUsers').mockImplementation(async () => {
        const fixtures = makeUsersFixture();
        if (reactivated) {
          fixtures[3] = {
            ...fixtures[3],
            status: ACCOUNT_STATUS.ACTIVE,
            blockedAt: null,
            blockedBy: null,
          };
        }
        return makeListResponse(fixtures);
      });

      let resolveReactivate!: (value: {
        userId: string;
        status: 'ACTIVE';
      }) => void;
      const reactivateSpy = vi
        .spyOn(adminUsersService, 'reactivateUser')
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveReactivate = resolve;
            }),
        );

      renderAdminUsers(['/admin/users']);
      const blockedRow = (
        await screen.findByText('blocked@example.com')
      ).closest('tr')!;

      await user.click(
        within(blockedRow).getByRole('button', { name: /reactivate/i }),
      );
      expect(
        screen.getByRole('dialog', { name: /reactivate user account/i }),
      ).toBeInTheDocument();

      // Cancel prevents API request
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));
      expect(reactivateSpy).not.toHaveBeenCalled();

      // Confirm and verify duplicate-click guard
      await user.click(
        within(blockedRow).getByRole('button', { name: /reactivate/i }),
      );
      await user.dblClick(
        screen.getByRole('button', { name: /confirm reactivate/i }),
      );
      expect(reactivateSpy).toHaveBeenCalledTimes(1);
      expect(
        screen.getByRole('button', { name: /reactivating/i }),
      ).toBeDisabled();

      await act(async () => {
        reactivated = true;
        resolveReactivate({
          userId: BLOCKED_USER_ID,
          status: ACCOUNT_STATUS.ACTIVE,
        });
      });

      expect(
        await screen.findByText(/user blocked@example.com has been reactivated/i),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(within(blockedRow).getByText('ACTIVE')).toBeInTheDocument();
      });
    });

    it.each([
      {
        label: 'pending email verification',
        message: 'Cannot reactivate an account pending email verification.',
      },
      {
        label: 'pending erasure request',
        message: 'Cannot reactivate an account with a pending erasure request.',
      },
      {
        label: 'completed permanent erasure',
        message:
          'Cannot reactivate an account whose erasure has already completed.',
      },
    ])(
      'displays backend rejection message when reactivation fails due to $label',
      async ({ message }) => {
        const user = userEvent.setup();
        seedSession(USER_ROLE.ADMIN);
        vi.spyOn(adminUsersService, 'listUsers').mockResolvedValue(
          makeListResponse(makeUsersFixture()),
        );
        vi.spyOn(adminUsersService, 'reactivateUser').mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 422,
            code: 'INVALID_ACCOUNT_STATE',
            message,
            isNetworkError: false,
          }),
        );

        renderAdminUsers(['/admin/users']);
        const inactiveRow = (
          await screen.findByText('inactive@example.com')
        ).closest('tr')!;

        await user.click(
          within(inactiveRow).getByRole('button', { name: /reactivate/i }),
        );
        await user.click(
          screen.getByRole('button', { name: /confirm reactivate/i }),
        );

        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(
          screen.getByRole('dialog', { name: /reactivate user account/i }),
        ).toBeInTheDocument();
      },
    );
  });

  describe('Modal overlay positioning, portal isolation, and focus restoration', () => {
    it('renders Suspend and Reactivate dialogs in document.body portals outside animated containers and restores trigger focus on close', async () => {
      const user = userEvent.setup();
      seedSession(USER_ROLE.ADMIN);
      vi.spyOn(adminUsersService, 'listUsers').mockResolvedValue(
        makeListResponse(makeUsersFixture()),
      );

      renderAdminUsers(['/admin/users']);
      const table = await screen.findByRole('table');

      // 1. Open Suspend dialog from row trigger
      const activeRow = within(table)
        .getByText('rahul@example.com')
        .closest('tr')!;
      const suspendTrigger = within(activeRow).getByRole('button', {
        name: /suspend/i,
      });

      await user.click(suspendTrigger);

      const suspendOverlay = screen.getByTestId('modal-overlay');
      const suspendDialog = screen.getByRole('dialog', {
        name: /suspend user account/i,
      });
      expect(suspendOverlay.parentElement).toBe(document.body);
      expect(screen.getByRole('main').contains(suspendOverlay)).toBe(false);
      expect(suspendOverlay).toHaveClass(
        'fixed',
        'inset-0',
        'z-50',
        'flex',
        'items-center',
        'justify-center',
      );
      expect(suspendDialog).toHaveAttribute('aria-modal', 'true');
      expect(document.body.style.overflow).toBe('hidden');

      // Cancel restores focus to the exact row Suspend button and unlocks body overflow
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));
      expect(
        screen.queryByRole('dialog', { name: /suspend user account/i }),
      ).not.toBeInTheDocument();
      expect(document.body.style.overflow).toBe('');
      expect(suspendTrigger).toHaveFocus();

      // 2. Open Reactivate dialog from row trigger
      const blockedRow = within(table)
        .getByText('blocked@example.com')
        .closest('tr')!;
      const reactivateTrigger = within(blockedRow).getByRole('button', {
        name: /reactivate/i,
      });

      await user.click(reactivateTrigger);

      const reactivateOverlay = screen.getByTestId('modal-overlay');
      const reactivateDialog = screen.getByRole('dialog', {
        name: /reactivate user account/i,
      });
      expect(reactivateOverlay.parentElement).toBe(document.body);
      expect(screen.getByRole('main').contains(reactivateOverlay)).toBe(false);
      expect(reactivateOverlay).toHaveClass(
        'fixed',
        'inset-0',
        'z-50',
        'flex',
        'items-center',
        'justify-center',
      );
      expect(reactivateDialog).toHaveAttribute('aria-modal', 'true');
      expect(document.body.style.overflow).toBe('hidden');

      // Escape closes and restores focus to Reactivate trigger
      await user.keyboard('{Escape}');
      expect(
        screen.queryByRole('dialog', { name: /reactivate user account/i }),
      ).not.toBeInTheDocument();
      expect(document.body.style.overflow).toBe('');
      expect(reactivateTrigger).toHaveFocus();
    });
  });
});
