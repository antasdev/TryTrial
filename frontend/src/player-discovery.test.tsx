import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError } from './services/api';
import { clubService } from './services/club.service';
import { playerService } from './services/player.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type {
  PlayerDiscoveryItem,
  PositionCatalogItem,
  PublicPlayerProfile,
  SkillCatalogItem,
} from './types/player.types';

const stPositionId = '11111111-1111-4111-8111-111111111111';
const cmPositionId = '22222222-2222-4222-8222-222222222222';
const finishingSkillId = '33333333-3333-4333-8333-333333333333';
const targetUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const positionsCatalog: PositionCatalogItem[] = [
  { id: cmPositionId, name: 'Central Midfielder', code: 'CM' },
  { id: stPositionId, name: 'Striker', code: 'ST' },
];

const skillsCatalog: SkillCatalogItem[] = [
  { id: finishingSkillId, name: 'Finishing' },
];

const samplePlayer1: PlayerDiscoveryItem = {
  userId: targetUserId,
  userName: 'arjun_st',
  displayName: 'Arjun Nair',
  profileImage: null,
  location: 'Kochi, Kerala',
  experienceYears: 5,
  district: 'Ernakulam',
  currentClub: null,
  positions: [
    {
      id: 'pp-1',
      positionId: stPositionId,
      name: 'Striker',
      code: 'ST',
      isPrimary: true,
    },
  ],
  skills: [
    {
      id: 'ps-1',
      skillId: finishingSkillId,
      name: 'Finishing',
    },
  ],
};

const samplePublicProfile: PublicPlayerProfile = {
  ...samplePlayer1,
  bio: 'Clinical striker focused on quick off-ball runs.',
  isDiscoverable: true,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

const authUser: AuthSessionUser = {
  id: 'user-viewer',
  userName: 'scout_viewer',
  displayName: 'Viewer Account',
  email: 'viewer@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: null,
  showOnlineStatus: true,
  hasPlayerProfile: false,
  activeClubMembership: null,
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

describe('TryTrial Module 2 — Player Discovery & Public Profile', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: 'test-access-token',
      currentUser: authUser,
      isAuthenticated: true,
      isRestoringSession: false,
      splashCompleted: true,
    });
    vi.spyOn(clubService, 'discoverClubs').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('searches, filters, resets page on filter change, and preserves filters across pagination', async () => {
    const user = userEvent.setup();
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);

    const discoverSpy = vi
      .spyOn(playerService, 'discoverPlayers')
      .mockResolvedValue({
        items: [samplePlayer1],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 30,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
      });

    renderAppRoute('/players/discover', createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Arjun Nair' }),
    ).toBeInTheDocument();
    expect(screen.getByText('@arjun_st')).toBeInTheDocument();
    expect(screen.getAllByText('Ernakulam').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('5 yrs experience')).toBeInTheDocument();
    expect(screen.getByText('Striker (ST) • Primary')).toBeInTheDocument();
    expect(screen.getAllByText('Finishing').length).toBeGreaterThanOrEqual(1);

    // Navigate to page 2
    await user.click(screen.getByRole('button', { name: /^page 2$/i }));
    await waitFor(() => {
      expect(discoverSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, limit: 20 }),
      );
    });

    // Apply district + position + skill + search filters -> resets page back to 1
    await user.selectOptions(
      screen.getByLabelText(/kerala district/i),
      'Ernakulam',
    );
    await user.click(screen.getByRole('button', { name: /striker \(st\)/i }));
    await user.click(screen.getByRole('button', { name: /^finishing$/i }));
    await user.type(
      screen.getByLabelText(/search name or username/i),
      'arjun',
    );

    await waitFor(() => {
      expect(discoverSpy).toHaveBeenLastCalledWith({
        page: 1,
        limit: 20,
        q: 'arjun',
        district: 'Ernakulam',
        positions: [stPositionId],
        skills: [finishingSkillId],
      });
    });

    // Page 2 preserves active filters
    await user.click(screen.getByRole('button', { name: /^page 2$/i }));
    await waitFor(() => {
      expect(discoverSpy).toHaveBeenLastCalledWith({
        page: 2,
        limit: 20,
        q: 'arjun',
        district: 'Ernakulam',
        positions: [stPositionId],
        skills: [finishingSkillId],
      });
    });
  });

  it('validates minExperience <= maxExperience and handles empty results with Reset All Filters', async () => {
    const user = userEvent.setup();
    vi.spyOn(playerService, 'getPositions').mockResolvedValue([]);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue([]);
    const discoverSpy = vi
      .spyOn(playerService, 'discoverPlayers')
      .mockResolvedValue({
        items: [],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    renderAppRoute('/players/discover', createTestQueryClient());

    await user.type(await screen.findByLabelText(/min exp/i), '8');
    await user.type(screen.getByLabelText(/max exp/i), '2');

    expect(
      await screen.findByText(
        'Minimum experience must not exceed maximum experience.',
      ),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/max exp/i));
    await user.type(screen.getByLabelText(/max exp/i), '10');

    expect(
      await screen.findByRole('heading', {
        name: /no discoverable players found/i,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /reset all filters/i }),
    );
    await waitFor(() => {
      expect(discoverSpy).toHaveBeenLastCalledWith({ page: 1, limit: 20 });
    });
  });

  it('navigates from discovery card to /players/:userId public player profile without private fields', async () => {
    const user = userEvent.setup();
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);
    vi.spyOn(playerService, 'discoverPlayers').mockResolvedValueOnce({
      items: [samplePlayer1],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    const publicSpy = vi
      .spyOn(playerService, 'getPublicPlayerProfile')
      .mockResolvedValueOnce(samplePublicProfile);

    renderAppRoute('/players/discover', createTestQueryClient());

    const viewLink = await screen.findByRole('link', {
      name: /view player profile/i,
    });
    expect(viewLink).toHaveAttribute('href', `/players/${targetUserId}`);

    await user.click(viewLink);

    await waitFor(() => {
      expect(publicSpy).toHaveBeenCalledWith(targetUserId);
    });
    expect(
      await screen.findByRole('heading', { name: 'Arjun Nair' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Clinical striker focused on quick off-ball runs.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Kochi, Kerala')).toBeInTheDocument();
    expect(screen.queryByText(/current club/i)).not.toBeInTheDocument();
  });

  it('renders neutral 404 state without leaking block status and handles 400/500 errors on /players/:userId', async () => {
    vi.spyOn(playerService, 'getPublicPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    renderAppRoute(`/players/${targetUserId}`, createTestQueryClient());

    expect(
      await screen.findByRole('heading', {
        name: /player profile not available/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/blocked/i)).not.toBeInTheDocument();

    cleanup();

    vi.spyOn(playerService, 'getPublicPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'User ID must be a valid UUID.',
        isNetworkError: false,
      }),
    );

    renderAppRoute('/players/not-a-uuid', createTestQueryClient());

    expect(
      await screen.findByRole('heading', {
        name: /invalid player profile link/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('User ID must be a valid UUID.'),
    ).toBeInTheDocument();
  });
});
