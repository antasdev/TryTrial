import { describe, expect, it } from 'vitest';
import type { OwnPlayerProfile } from '../types/player.types';
import {
  buildCreatePlayerProfilePayload,
  buildDiscoverPlayersQueryObject,
  buildUpdatePlayerProfileDiff,
  createPlayerProfileFormSchema,
  validateDiscoveryExperienceFilter,
} from './player.schemas';

const posId1 = '11111111-1111-4111-8111-111111111111';
const posId2 = '22222222-2222-4222-8222-222222222222';
const skillId1 = '33333333-3333-4333-8333-333333333333';

const baselineProfile: OwnPlayerProfile = {
  id: 'profile-1',
  experienceYears: 3,
  district: 'Ernakulam',
  isDiscoverable: true,
  positions: [],
  skills: [],
  currentClub: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-28T00:00:00.000Z',
};

describe('player.schemas', () => {
  it('validates create player profile inputs cleanly', () => {
    expect(
      createPlayerProfileFormSchema.safeParse({
        experienceYears: '5',
        district: 'Thrissur',
        isDiscoverable: true,
        selectedPositionIds: [posId1, posId2],
        primaryPositionId: posId1,
        selectedSkillIds: [skillId1],
      }).success,
    ).toBe(true);

    expect(
      createPlayerProfileFormSchema.safeParse({
        experienceYears: '2.5',
        district: '',
        isDiscoverable: true,
        selectedPositionIds: [],
        primaryPositionId: '',
        selectedSkillIds: [],
      }).success,
    ).toBe(false);

    expect(
      createPlayerProfileFormSchema.safeParse({
        experienceYears: '-1',
        district: '',
        isDiscoverable: true,
        selectedPositionIds: [],
        primaryPositionId: '',
        selectedSkillIds: [],
      }).success,
    ).toBe(false);

    expect(
      createPlayerProfileFormSchema.safeParse({
        experienceYears: '',
        district: '',
        isDiscoverable: true,
        selectedPositionIds: [posId1],
        primaryPositionId: posId2,
        selectedSkillIds: [],
      }).success,
    ).toBe(false);
  });

  it('builds create payloads and minimal edit diffs', () => {
    expect(
      buildCreatePlayerProfilePayload({
        experienceYears: '',
        district: '',
        isDiscoverable: false,
        selectedPositionIds: [posId1, posId2],
        primaryPositionId: posId2,
        selectedSkillIds: [skillId1],
      }),
    ).toEqual({
      experienceYears: null,
      district: null,
      isDiscoverable: false,
      positions: [
        { positionId: posId1, isPrimary: false },
        { positionId: posId2, isPrimary: true },
      ],
      skillIds: [skillId1],
    });

    expect(
      buildUpdatePlayerProfileDiff(
        { experienceYears: '3', district: 'Ernakulam' },
        baselineProfile,
      ),
    ).toBeNull();

    expect(
      buildUpdatePlayerProfileDiff(
        { experienceYears: '', district: 'Ernakulam' },
        baselineProfile,
      ),
    ).toEqual({ experienceYears: null });
  });

  it('validates discovery experience bounds and omits empty query params', () => {
    expect(validateDiscoveryExperienceFilter('5', '3')).toEqual({
      error: 'Minimum experience must not exceed maximum experience.',
    });
    expect(validateDiscoveryExperienceFilter('1.5', '')).toEqual({
      error: 'Minimum experience must be a non-negative whole number.',
    });
    expect(validateDiscoveryExperienceFilter('2', '8')).toEqual({
      minExperience: 2,
      maxExperience: 8,
      error: null,
    });

    expect(
      buildDiscoverPlayersQueryObject({
        q: '   ',
        district: '',
        positions: [],
        skills: [],
        page: 1,
        limit: 20,
      }),
    ).toEqual({ page: 1, limit: 20 });

    expect(
      buildDiscoverPlayersQueryObject({
        q: '  midfielder ',
        district: 'Kozhikode',
        positions: [posId2, posId1, posId1],
        skills: [skillId1],
        minExperience: 1,
        page: 3,
        limit: 50,
      }),
    ).toEqual({
      page: 3,
      limit: 50,
      q: 'midfielder',
      positions: `${posId1},${posId2}`,
      skills: skillId1,
      minExperience: 1,
      district: 'Kozhikode',
    });
  });
});
