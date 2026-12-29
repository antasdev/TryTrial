import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError } from './services/api';
import { playerService } from './services/player.service';
import { profileService } from './services/profile.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type {
  OwnPlayerProfile,
  PositionCatalogItem,
  SkillCatalogItem,
} from './types/player.types';
import type { OwnUserProfile } from './types/profile.types';

const stPositionId = '11111111-1111-4111-8111-111111111111';
const lwPositionId = '22222222-2222-4222-8222-222222222222';
const cmPositionId = '33333333-3333-4333-8333-333333333333';
const finishingSkillId = '44444444-4444-4444-8444-444444444444';
const dribblingSkillId = '55555555-5555-4555-8555-555555555555';

const positionsCatalog: PositionCatalogItem[] = [
  { id: cmPositionId, name: 'Central Midfielder', code: 'CM' },
  { id: lwPositionId, name: 'Left Winger', code: 'LW' },
  { id: stPositionId, name: 'Striker', code: 'ST' },
];

const skillsCatalog: SkillCatalogItem[] = [
  { id: dribblingSkillId, name: 'Dribbling' },
  { id: finishingSkillId, name: 'Finishing' },
];

const baseUser: AuthSessionUser = {
  id: 'user-123',
  userName: 'kerala_striker',
  displayName: 'Rahul Menon',
  email: 'rahul@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: 'Kochi',
  showOnlineStatus: true,
  hasPlayerProfile: false,
  activeClubMembership: null,
};

const samplePlayerProfile: OwnPlayerProfile = {
  id: 'pp-uuid-1',
  experienceYears: 4,
  district: 'Ernakulam',
  isDiscoverable: true,
  positions: [
    {
      id: 'ppos-1',
      positionId: stPositionId,
      name: 'Striker',
      code: 'ST',
      isPrimary: true,
    },
  ],
  skills: [
    {
      id: 'pskill-1',
      skillId: finishingSkillId,
      name: 'Finishing',
    },
  ],
  currentClub: null,
  createdAt: '2026-12-29T08:00:00.000Z',
  updatedAt: '2026-12-29T09:00:00.000Z',
};

const sampleUserProfile: OwnUserProfile = {
  id: 'user-123',
  userName: 'kerala_striker',
  displayName: 'Rahul Menon',
  phoneNo: null,
  dateOfBirth: null,
  profileImage: null,
  bio: 'Forward playing in Ernakulam.',
  location: 'Kochi',
  showOnlineStatus: true,
  lastSeenAt: null,
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { staleTime: 60_000, retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function seedSession(user: AuthSessionUser = baseUser): void {
  useAuthStore.setState({
    accessToken: 'test-access-token',
    currentUser: user,
    isAuthenticated: true,
    isRestoringSession: false,
    splashCompleted: true,
  });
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

describe('TryTrial Module 2 — Player Profile Lifecycle & Management', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: null,
      currentUser: null,
      isAuthenticated: false,
      isRestoringSession: false,
      splashCompleted: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users from player routes to /login', async () => {
    renderAppRoute('/players/profile', createTestQueryClient());
    expect(
      await screen.findByRole('heading', { name: /sign in to trytrial/i }),
    ).toBeInTheDocument();
  });

  it('treats 404 PLAYER_PROFILE_NOT_FOUND as an empty state even if auth hasPlayerProfile is true', async () => {
    seedSession({ ...baseUser, hasPlayerProfile: true });
    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    renderAppRoute('/players/profile', createTestQueryClient());

    expect(
      await screen.findByRole('heading', {
        name: /no football player profile yet/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /create football profile/i }),
    ).toHaveAttribute('href', '/players/profile/create');
    expect(
      screen.queryByRole('heading', { name: /unable to load/i }),
    ).not.toBeInTheDocument();
  });

  it('shows server error + retry when GET /players/profile/me fails with 500', async () => {
    const user = userEvent.setup();
    seedSession();
    const getSpy = vi
      .spyOn(playerService, 'getMyPlayerProfile')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Database temporarily unavailable.',
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(samplePlayerProfile);
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);

    renderAppRoute('/players/profile', createTestQueryClient());

    expect(
      await screen.findByRole('heading', {
        name: /unable to load football profile/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Database temporarily unavailable.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect(
      await screen.findByRole('heading', { name: /my football profile/i }),
    ).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it('validates and creates a PlayerProfile including district, primary position, skills, and visibility', async () => {
    const user = userEvent.setup();
    seedSession();

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);
    const createSpy = vi
      .spyOn(playerService, 'createPlayerProfile')
      .mockResolvedValueOnce(samplePlayerProfile);

    renderAppRoute('/players/profile/create', createTestQueryClient());

    expect(
      await screen.findByRole('heading', {
        name: /create football player profile/i,
      }),
    ).toBeInTheDocument();

    // Invalid experience blocks submission
    const experienceInput = screen.getByLabelText(/experience \(years\)/i);
    await user.type(experienceInput, '2.5');
    await user.click(
      screen.getByRole('button', { name: /create football profile/i }),
    );
    expect(
      await screen.findByText(
        /experience years must be a non-negative whole number/i,
      ),
    ).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Fix experience and select district, positions, primary position, skill
    await user.clear(experienceInput);
    await user.type(experienceInput, '4');
    await user.selectOptions(
      screen.getByLabelText(/kerala district/i),
      'Ernakulam',
    );
    await user.click(screen.getByRole('button', { name: /striker \(st\)/i }));
    await user.click(screen.getByRole('button', { name: /make primary/i }));
    await user.click(screen.getByRole('button', { name: /^finishing$/i }));

    await user.click(
      screen.getByRole('button', { name: /create football profile/i }),
    );

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        experienceYears: 4,
        district: 'Ernakulam',
        isDiscoverable: true,
        positions: [{ positionId: stPositionId, isPrimary: true }],
        skillIds: [finishingSkillId],
      });
    });

    expect(
      await screen.findByRole('heading', { name: /my football profile/i }),
    ).toBeInTheDocument();
  });

  it('edits PlayerProfile only when changed and toggles discoverability via /visibility', async () => {
    const user = userEvent.setup();
    seedSession();

    vi.spyOn(playerService, 'getMyPlayerProfile').mockResolvedValueOnce(
      samplePlayerProfile,
    );
    const updateSpy = vi
      .spyOn(playerService, 'updateMyPlayerProfile')
      .mockResolvedValueOnce({
        ...samplePlayerProfile,
        district: 'Kozhikode',
      });
    const visibilitySpy = vi
      .spyOn(playerService, 'updatePlayerVisibility')
      .mockResolvedValueOnce({ isDiscoverable: false });

    renderAppRoute('/players/profile/edit', createTestQueryClient());

    const experienceInput = await screen.findByLabelText(/experience \(years\)/i);
    expect(experienceInput).toHaveValue('4');
    expect(screen.getByLabelText(/kerala district/i)).toHaveValue('Ernakulam');

    // Unchanged save shows info message and skips PATCH
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText(/no changes detected/i),
    ).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();

    // Update district only -> sends minimal diff
    await user.selectOptions(
      screen.getByLabelText(/kerala district/i),
      'Kozhikode',
    );
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ district: 'Kozhikode' });
    });
    expect(
      await screen.findByText(/football player profile updated successfully/i),
    ).toBeInTheDocument();

    // Dedicated visibility endpoint toggle
    await user.click(screen.getByRole('button', { name: /hide profile/i }));
    await waitFor(() => {
      expect(visibilitySpy).toHaveBeenCalledWith({ isDiscoverable: false });
    });
    expect(
      await screen.findByText(
        /your football profile is now hidden from player discovery/i,
      ),
    ).toBeInTheDocument();
  });

  it('manages playing positions (add, replace primary, Option B remove-and-re-add copy, remove) and skills', async () => {
    const user = userEvent.setup();
    seedSession();

    vi.spyOn(playerService, 'getMyPlayerProfile').mockResolvedValueOnce(
      samplePlayerProfile,
    );
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);

    const addPosSpy = vi
      .spyOn(playerService, 'addMyPosition')
      .mockResolvedValueOnce([
        { ...samplePlayerProfile.positions[0], isPrimary: false },
        {
          id: 'ppos-2',
          positionId: lwPositionId,
          name: 'Left Winger',
          code: 'LW',
          isPrimary: true,
        },
      ]);
    const removePosSpy = vi
      .spyOn(playerService, 'removeMyPosition')
      .mockResolvedValueOnce([
        {
          id: 'ppos-2',
          positionId: lwPositionId,
          name: 'Left Winger',
          code: 'LW',
          isPrimary: true,
        },
      ]);
    const addSkillSpy = vi
      .spyOn(playerService, 'addMySkill')
      .mockResolvedValueOnce([
        ...samplePlayerProfile.skills,
        {
          id: 'pskill-2',
          skillId: dribblingSkillId,
          name: 'Dribbling',
        },
      ]);
    const removeSkillSpy = vi
      .spyOn(playerService, 'removeMySkill')
      .mockResolvedValueOnce(samplePlayerProfile.skills);

    renderAppRoute('/players/profile', createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: /my football profile/i }),
    ).toBeInTheDocument();

    // Add LW as new primary position -> replaces ST primary badge
    const posSelect = await screen.findByLabelText(/select position/i);
    await user.selectOptions(posSelect, lwPositionId);
    await user.click(
      screen.getByLabelText(/set as primary playing position/i),
    );
    expect(
      screen.getByText(/will replace/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^add position$/i }));
    await waitFor(() => {
      expect(addPosSpy).toHaveBeenCalledWith({
        positionId: lwPositionId,
        isPrimary: true,
      });
    });

    // Option B instructions appear for secondary position promotion
    expect(
      await screen.findByText(
        /to promote an already-assigned secondary position to primary, remove it first/i,
      ),
    ).toBeInTheDocument();

    // Remove ST
    await user.click(
      screen.getByRole('button', { name: /remove striker position/i }),
    );
    await waitFor(() => {
      expect(removePosSpy).toHaveBeenCalledWith(stPositionId);
    });

    // Add Dribbling skill and then remove it
    await user.click(screen.getByRole('button', { name: /^add skill$/i }));
    await waitFor(() => {
      expect(addSkillSpy).toHaveBeenCalledWith({ skillId: dribblingSkillId });
    });

    await user.click(
      screen.getByRole('button', { name: /remove dribbling skill/i }),
    );
    await waitFor(() => {
      expect(removeSkillSpy).toHaveBeenCalledWith(dribblingSkillId);
    });
  });

  it('displays mutation error feedback when adding a skill fails', async () => {
    const user = userEvent.setup();
    seedSession();

    vi.spyOn(playerService, 'getMyPlayerProfile').mockResolvedValueOnce(
      samplePlayerProfile,
    );
    vi.spyOn(playerService, 'getPositions').mockResolvedValue([]);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);
    vi.spyOn(playerService, 'addMySkill').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 409,
        code: 'DUPLICATE_PLAYER_SKILL',
        message: 'This skill is already assigned to the player profile.',
        isNetworkError: false,
      }),
    );

    renderAppRoute('/players/profile', createTestQueryClient());

    await user.click(
      await screen.findByRole('button', { name: /^add skill$/i }),
    );

    expect(
      await screen.findByText(
        'This skill is already assigned to the player profile.',
      ),
    ).toBeInTheDocument();
  });

  it('connects Football Profile tab on /profile to actual player profile state', async () => {
    const user = userEvent.setup();
    seedSession();

    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      sampleUserProfile,
    );
    vi.spyOn(playerService, 'getMyPlayerProfile').mockResolvedValueOnce(
      samplePlayerProfile,
    );

    renderAppRoute('/profile', createTestQueryClient());

    const footballTab = await screen.findByRole('tab', {
      name: /football profile/i,
    });
    await user.click(footballTab);

    expect(
      await screen.findByRole('link', { name: /manage football profile/i }),
    ).toHaveAttribute('href', '/players/profile');
    expect(screen.getByText('Ernakulam')).toBeInTheDocument();
    expect(screen.getByText('4 years')).toBeInTheDocument();
  });

  it('shows Player Profile Active on PassportSummaryCard even when auth hasPlayerProfile is false, and avoids false No Player Profile flash while loading', async () => {
    seedSession({ ...baseUser, hasPlayerProfile: false });
    const getProfileSpy = vi
      .spyOn(playerService, 'getMyPlayerProfile')
      .mockResolvedValueOnce(samplePlayerProfile);

    renderAppRoute('/passport', createTestQueryClient());

    expect(
      await screen.findByText(/USER • Player Profile Active/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/No Player Profile/i),
    ).not.toBeInTheDocument();
    expect(getProfileSpy).toHaveBeenCalledTimes(1);
  });

  it('shows loading state before settling on No Player Profile for 404 PLAYER_PROFILE_NOT_FOUND on PassportSummaryCard', async () => {
    seedSession({ ...baseUser, hasPlayerProfile: true });

    let rejectPending!: (error: unknown) => void;
    vi.spyOn(playerService, 'getMyPlayerProfile').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectPending = reject;
        }),
    );

    renderAppRoute('/passport', createTestQueryClient());

    expect(
      screen.getByText(/USER • Checking player profile\.\.\./i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/No Player Profile/i),
    ).not.toBeInTheDocument();

    rejectPending(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    expect(
      await screen.findByText(/USER • No Player Profile/i),
    ).toBeInTheDocument();
  });

  it('shows unavailable status on PassportSummaryCard for non-404 errors and reuses shared query cache across navigation', async () => {
    const user = userEvent.setup();
    seedSession({ ...baseUser, hasPlayerProfile: false });

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Database error',
        isNetworkError: false,
      }),
    );

    renderAppRoute('/passport', createTestQueryClient());

    expect(
      await screen.findByText(/USER • Player profile unavailable/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/No Player Profile/i),
    ).not.toBeInTheDocument();

    cleanup();

    // Shared cache sync: creating a PlayerProfile populates cache so navigating to /passport avoids extra GET
    const queryClient = createTestQueryClient();
    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );
    vi.spyOn(playerService, 'getPositions').mockResolvedValue(positionsCatalog);
    vi.spyOn(playerService, 'getSkills').mockResolvedValue(skillsCatalog);
    vi.spyOn(playerService, 'createPlayerProfile').mockResolvedValueOnce(
      samplePlayerProfile,
    );

    renderAppRoute('/players/profile/create', queryClient);

    expect(
      await screen.findByRole('heading', {
        name: /create football player profile/i,
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /create football profile/i }),
    );
    expect(
      await screen.findByRole('heading', { name: /my football profile/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /^passport$/i }));
    expect(
      await screen.findByText(/USER • Player Profile Active/i),
    ).toBeInTheDocument();
  });
});
