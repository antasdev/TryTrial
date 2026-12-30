import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OwnPlayerProfile,
  PlayerDiscoveryItem,
  PlayerPosition,
  PlayerSkill,
  PositionCatalogItem,
  PublicPlayerProfile,
  SkillCatalogItem,
} from '../types/player.types';
import { ApiServiceError, apiClient } from './api';
import { playerService } from './player.service';

const meta = {
  requestId: 'req-p-1',
  timestamp: '2026-12-29T15:00:00.000Z',
};

const samplePositions: PlayerPosition[] = [
  {
    id: 'pp-1',
    positionId: '11111111-1111-4111-8111-111111111111',
    name: 'Striker',
    code: 'ST',
    isPrimary: true,
  },
];

const sampleSkills: PlayerSkill[] = [
  {
    id: 'ps-1',
    skillId: '22222222-2222-4222-8222-222222222222',
    name: 'Finishing',
  },
];

const sampleOwnProfile: OwnPlayerProfile = {
  id: 'player-profile-1',
  experienceYears: 4,
  district: 'Ernakulam',
  isDiscoverable: true,
  positions: samplePositions,
  skills: sampleSkills,
  currentClub: null,
  createdAt: '2026-12-29T10:00:00.000Z',
  updatedAt: '2026-12-29T12:00:00.000Z',
};

describe('playerService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls GET, POST, PATCH, and visibility endpoints on /players/profile', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, data: sampleOwnProfile, meta },
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: sampleOwnProfile, meta },
    });
    const patchSpy = vi
      .spyOn(apiClient, 'patch')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { ...sampleOwnProfile, district: 'Kozhikode' },
          meta,
        },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: { isDiscoverable: false }, meta },
      });

    await expect(playerService.getMyPlayerProfile()).resolves.toEqual(
      sampleOwnProfile,
    );
    expect(getSpy).toHaveBeenCalledWith('/players/profile/me');

    const createPayload = {
      experienceYears: 4,
      district: 'Ernakulam' as const,
      isDiscoverable: true,
      positions: [
        {
          positionId: '11111111-1111-4111-8111-111111111111',
          isPrimary: true,
        },
      ],
      skillIds: ['22222222-2222-4222-8222-222222222222'],
    };
    await expect(
      playerService.createPlayerProfile(createPayload),
    ).resolves.toEqual(sampleOwnProfile);
    expect(postSpy).toHaveBeenCalledWith('/players/profile', createPayload);

    await expect(
      playerService.updateMyPlayerProfile({ district: 'Kozhikode' }),
    ).resolves.toEqual({ ...sampleOwnProfile, district: 'Kozhikode' });
    expect(patchSpy).toHaveBeenNthCalledWith(1, '/players/profile/me', {
      district: 'Kozhikode',
    });

    await expect(
      playerService.updatePlayerVisibility({ isDiscoverable: false }),
    ).resolves.toEqual({ isDiscoverable: false });
    expect(patchSpy).toHaveBeenNthCalledWith(
      2,
      '/players/profile/me/visibility',
      { isDiscoverable: false },
    );
  });

  it('calls position and skill catalog + assignment endpoints correctly', async () => {
    const positionCatalog: PositionCatalogItem[] = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Striker',
        code: 'ST',
      },
    ];
    const skillCatalog: SkillCatalogItem[] = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Finishing',
      },
    ];

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: { success: true, data: positionCatalog, meta },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: skillCatalog, meta },
      });
    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        data: { success: true, data: samplePositions, meta },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: sampleSkills, meta },
      });
    const deleteSpy = vi
      .spyOn(apiClient, 'delete')
      .mockResolvedValueOnce({
        data: { success: true, data: [], meta },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: [], meta },
      });

    await expect(playerService.getPositions()).resolves.toEqual(positionCatalog);
    expect(getSpy).toHaveBeenNthCalledWith(1, '/players/positions');

    await expect(playerService.getSkills()).resolves.toEqual(skillCatalog);
    expect(getSpy).toHaveBeenNthCalledWith(2, '/players/skills');

    await expect(
      playerService.addMyPosition({
        positionId: '11111111-1111-4111-8111-111111111111',
        isPrimary: true,
      }),
    ).resolves.toEqual(samplePositions);
    expect(postSpy).toHaveBeenNthCalledWith(1, '/players/profile/me/positions', {
      positionId: '11111111-1111-4111-8111-111111111111',
      isPrimary: true,
    });

    await expect(
      playerService.addMySkill({
        skillId: '22222222-2222-4222-8222-222222222222',
      }),
    ).resolves.toEqual(sampleSkills);
    expect(postSpy).toHaveBeenNthCalledWith(2, '/players/profile/me/skills', {
      skillId: '22222222-2222-4222-8222-222222222222',
    });

    await expect(
      playerService.removeMyPosition('11111111-1111-4111-8111-111111111111'),
    ).resolves.toEqual([]);
    expect(deleteSpy).toHaveBeenNthCalledWith(
      1,
      '/players/profile/me/positions/11111111-1111-4111-8111-111111111111',
    );

    await expect(
      playerService.removeMySkill('22222222-2222-4222-8222-222222222222'),
    ).resolves.toEqual([]);
    expect(deleteSpy).toHaveBeenNthCalledWith(
      2,
      '/players/profile/me/skills/22222222-2222-4222-8222-222222222222',
    );
  });

  it('serializes discoverPlayers params strictly and handles public player profiles', async () => {
    const discoveryItem: PlayerDiscoveryItem = {
      userId: '33333333-3333-4333-8333-333333333333',
      userName: 'arjun_rw',
      displayName: 'Arjun Nair',
      profileImage: null,
      location: 'Kochi',
      experienceYears: 5,
      district: 'Ernakulam',
      currentClub: null,
      positions: samplePositions,
      skills: sampleSkills,
    };

    const publicProfile: PublicPlayerProfile = {
      ...discoveryItem,
      bio: 'Left-footed forward.',
      isDiscoverable: true,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };

    const pagination = {
      page: 2,
      limit: 20,
      totalItems: 25,
      totalPages: 2,
      hasNextPage: false,
      hasPreviousPage: true,
    };

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: { success: true, data: [discoveryItem], pagination, meta },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: publicProfile, meta },
      });

    const discoveryRes = await playerService.discoverPlayers({
      q: '  arjun  ',
      district: 'Ernakulam',
      positions: [
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ],
      skills: ['22222222-2222-4222-8222-222222222222'],
      minExperience: 2,
      maxExperience: 6,
      page: 2,
      limit: 20,
    });

    expect(discoveryRes).toEqual({
      items: [discoveryItem],
      pagination,
    });
    expect(getSpy).toHaveBeenNthCalledWith(1, '/players/discover', {
      params: {
        page: 2,
        limit: 20,
        q: 'arjun',
        positions:
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa,bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        skills: '22222222-2222-4222-8222-222222222222',
        minExperience: 2,
        maxExperience: 6,
        district: 'Ernakulam',
      },
    });

    await expect(
      playerService.getPublicPlayerProfile(
        '33333333-3333-4333-8333-333333333333',
      ),
    ).resolves.toEqual(publicProfile);
    expect(getSpy).toHaveBeenNthCalledWith(
      2,
      '/players/33333333-3333-4333-8333-333333333333/profile',
    );
  });

  it('normalizes backend errors into ApiServiceError', async () => {
    const axiosErr = new AxiosError(
      'Not Found',
      'ERR_BAD_REQUEST',
      { headers: new AxiosHeaders() },
      {},
      {
        status: 404,
        statusText: 'Not Found',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: 'PLAYER_PROFILE_NOT_FOUND',
            message: 'Player profile was not found.',
          },
          meta,
        },
      },
    );

    vi.spyOn(apiClient, 'get').mockRejectedValueOnce(axiosErr);

    await expect(playerService.getMyPlayerProfile()).rejects.toMatchObject({
      name: 'ApiServiceError',
      statusCode: 404,
      code: 'PLAYER_PROFILE_NOT_FOUND',
      message: 'Player profile was not found.',
    } satisfies Partial<ApiServiceError>);
  });
});
