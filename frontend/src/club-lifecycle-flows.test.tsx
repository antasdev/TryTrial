import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { authService } from './services/auth.service';
import { clubService } from './services/club.service';
import { playerService } from './services/player.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type {
  ClubActiveMember,
  ClubDetail,
  ClubManagerTransferDetail,
  ReceivedClubInvitation,
} from './types/club.types';

const playerUser: AuthSessionUser = {
  id: 'player-user-1',
  userName: 'arjun_rw',
  displayName: 'Arjun Nair',
  email: 'arjun@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: 'Kochi',
  showOnlineStatus: true,
  hasPlayerProfile: true,
  activeClubMembership: {
    membershipId: 'mem-p1',
    clubId: 'club-1',
    clubName: 'Kochi United FC',
    role: 'PLAYER',
    joinedAt: '2026-12-20T10:00:00.000Z',
  },
};

const sampleClubDetail: ClubDetail = {
  id: 'club-1',
  name: 'Kochi United FC',
  description: 'Amateur football club',
  logoUrl: null,
  coverImageUrl: null,
  location: 'Kaloor, Kochi',
  district: 'Ernakulam',
  contactEmail: 'info@kochiunited.in',
  contactPhone: null,
  status: 'ACTIVE',
  activeMemberCount: 2,
  manager: {
    userId: 'manager-1',
    userName: 'coach_rahul',
    displayName: 'Rahul Menon',
    profileImageUrl: null,
  },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-29T10:00:00.000Z',
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function renderAppRoute(initialRoute: string, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TryTrial Module 3 — Membership Lifecycle, Transfers & Player Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: 'test-access-token',
      currentUser: playerUser,
      isAuthenticated: true,
      isRestoringSession: false,
    });
    vi.spyOn(authService, 'getCurrentUser').mockResolvedValue({
      id: playerUser.id,
      email: playerUser.email,
      role: playerUser.role,
      status: playerUser.status,
      emailVerifiedAt: playerUser.emailVerifiedAt,
      profile: {
        userName: playerUser.userName,
        displayName: playerUser.displayName,
        profileImageUrl: playerUser.profileImageUrl,
        location: playerUser.location,
        showOnlineStatus: playerUser.showOnlineStatus,
      },
      hasPlayerProfile: playerUser.hasPlayerProfile,
      activeClubMembership: playerUser.activeClubMembership,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('submits join request from club detail when user has no active club', async () => {
    useAuthStore.setState({
      currentUser: { ...playerUser, activeClubMembership: null },
    });
    vi.spyOn(clubService, 'getClubDetail').mockResolvedValue(sampleClubDetail);
    const activeRoster: ClubActiveMember[] = [
      {
        membershipId: 'mem-mgr',
        userId: 'manager-1',
        role: 'MANAGER',
        joinedAt: '2026-12-01T10:00:00.000Z',
        userName: 'coach_rahul',
        displayName: 'Rahul Menon',
        profileImageUrl: null,
        positions: [],
      },
    ];
    vi.spyOn(clubService, 'listActiveClubMembers').mockResolvedValue({
      items: activeRoster,
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'listOwnJoinRequests').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    const joinSpy = vi
      .spyOn(clubService, 'submitJoinRequest')
      .mockResolvedValue({
        id: 'jr-1',
        clubId: sampleClubDetail.id,
        userId: playerUser.id,
        status: 'PENDING',
        reviewedBy: null,
        createdAt: '2026-12-30T00:00:00.000Z',
        reviewedAt: null,
        eligibleToRequestAt: null,
      });

    const user = userEvent.setup();
    renderAppRoute(`/clubs/${sampleClubDetail.id}`, createTestQueryClient());

    await screen.findByRole('heading', { name: 'Kochi United FC' });
    await user.click(screen.getByRole('button', { name: /request to join/i }));

    await waitFor(() => {
      expect(joinSpy).toHaveBeenCalledWith(sampleClubDetail.id);
    });
    expect(
      await screen.findByText(/your join request has been sent/i),
    ).toBeInTheDocument();
  });

  it('accepts invitation and accepts pending manager transfer on /clubs/my', async () => {
    const pendingInvite: ReceivedClubInvitation = {
      id: 'inv-1',
      clubId: 'club-1',
      invitedUserId: playerUser.id,
      invitedBy: 'manager-1',
      status: 'PENDING',
      expiresAt: '2027-01-05T00:00:00.000Z',
      respondedAt: null,
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
      club: {
        id: 'club-1',
        name: 'Kochi United FC',
        district: 'Ernakulam',
        logoUrl: null,
        status: 'ACTIVE',
      },
      inviter: {
        userId: 'manager-1',
        userName: 'coach_rahul',
        displayName: 'Rahul Menon',
        profileImageUrl: null,
      },
    };
    const pendingTransfer: ClubManagerTransferDetail = {
      id: 'tr-1',
      clubId: 'club-1',
      currentManagerId: 'manager-1',
      newManagerId: playerUser.id,
      status: 'PENDING',
      requestedAt: '2026-12-29T00:00:00.000Z',
      expiresAt: '2027-01-05T00:00:00.000Z',
      respondedAt: null,
      completedAt: null,
      club: pendingInvite.club,
      currentManager: pendingInvite.inviter,
      newManager: {
        userId: playerUser.id,
        userName: playerUser.userName,
        displayName: playerUser.displayName,
        profileImageUrl: null,
      },
    };

    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue({
      membership: {
        id: 'mem-p1',
        clubId: 'club-1',
        userId: playerUser.id,
        role: 'PLAYER',
        status: 'ACTIVE',
        joinedAt: '2026-12-20T10:00:00.000Z',
      },
      club: pendingInvite.club,
    });
    vi.spyOn(clubService, 'listReceivedInvitations').mockResolvedValue({
      items: [pendingInvite],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listOwnJoinRequests').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listOwnMembershipHistory').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'getCurrentManagerTransfer').mockResolvedValue(
      pendingTransfer,
    );
    const acceptTransferSpy = vi
      .spyOn(clubService, 'acceptManagerTransfer')
      .mockResolvedValue({
        transfer: { ...pendingTransfer, status: 'ACCEPTED' },
        newManagerMembership: {
          id: 'mem-p1',
          clubId: 'club-1',
          userId: playerUser.id,
          role: 'MANAGER',
          status: 'ACTIVE',
          joinedAt: '2026-12-20T10:00:00.000Z',
        },
        previousManagerMembership: {
          id: 'mem-mgr',
          clubId: 'club-1',
          userId: 'manager-1',
          role: 'PLAYER',
          status: 'ACTIVE',
          joinedAt: '2026-12-01T10:00:00.000Z',
        },
      });

    const user = userEvent.setup();
    renderAppRoute('/clubs/my', createTestQueryClient());

    await screen.findByRole('heading', { name: /my club & memberships/i });
    expect(await screen.findByText(/dual-consent rule/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /accept transfer/i }));
    await waitFor(() => {
      expect(acceptTransferSpy).toHaveBeenCalledWith('club-1', 'tr-1');
    });
  });

  it('displays player currentClub on discovery card and filters by clubId', async () => {
    vi.spyOn(playerService, 'getPositions').mockResolvedValue([]);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue([]);
    vi.spyOn(clubService, 'discoverClubs').mockResolvedValue({
      items: [
        {
          id: 'club-1',
          name: 'Kochi United FC',
          description: null,
          logoUrl: null,
          coverImageUrl: null,
          location: 'Kaloor',
          district: 'Ernakulam',
          status: 'ACTIVE',
          activeMemberCount: 10,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    const discoverPlayersSpy = vi
      .spyOn(playerService, 'discoverPlayers')
      .mockResolvedValue({
        items: [
          {
            userId: 'player-user-1',
            userName: 'arjun_rw',
            displayName: 'Arjun Nair',
            profileImage: null,
            location: 'Kochi',
            experienceYears: 5,
            district: 'Ernakulam',
            currentClub: {
              clubId: 'club-1',
              clubName: 'Kochi United FC',
              role: 'PLAYER',
              joinedAt: '2026-12-20T10:00:00.000Z',
            },
            positions: [],
            skills: [],
          },
        ],
        pagination: {
          page: 1,
          limit: 12,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    const user = userEvent.setup();
    renderAppRoute('/players/discover', createTestQueryClient());

    expect(
      await screen.findByRole('link', { name: /kochi united fc \(player\)/i }),
    ).toHaveAttribute('href', '/clubs/club-1');

    await user.selectOptions(screen.getByLabelText(/^club$/i), 'club-1');
    await waitFor(() => {
      expect(discoverPlayersSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ clubId: 'club-1' }),
      );
    });
  });
});
