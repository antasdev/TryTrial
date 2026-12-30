import { z } from 'zod';
import {
  KERALA_DISTRICTS,
  type CreatePlayerProfileFormValues,
  type CreatePlayerProfileRequest,
  type DiscoverPlayersParams,
  type EditPlayerProfileFormValues,
  type KeralaDistrict,
  type OwnPlayerProfile,
  type UpdateOwnPlayerProfileRequest,
} from '../types/player.types';

export const PLAYER_DEFAULT_PAGE = 1;
export const PLAYER_DEFAULT_LIMIT = 20;
export const PLAYER_MAX_LIMIT = 50;
export const PLAYER_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
export const MAX_PLAYER_EXPERIENCE_YEARS = 2_147_483_647;
export const PLAYER_SEARCH_MAX_LENGTH = 100;

export const keralaDistrictEnumSchema = z.enum(KERALA_DISTRICTS, {
  error: 'District must be one of the 14 approved Kerala districts.',
});

export function isValidKeralaDistrict(value: string): value is KeralaDistrict {
  return (KERALA_DISTRICTS as readonly string[]).includes(value);
}

const optionalExperienceInputSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === '' || /^\d+$/.test(value),
    'Experience years must be a non-negative whole number.',
  )
  .refine((value) => {
    if (value === '') return true;
    const parsed = Number.parseInt(value, 10);
    return (
      Number.isSafeInteger(parsed) &&
      parsed >= 0 &&
      parsed <= MAX_PLAYER_EXPERIENCE_YEARS
    );
  }, 'Experience years must be within the allowed non-negative integer range.');

const optionalDistrictInputSchema = z
  .union([z.literal(''), keralaDistrictEnumSchema])
  .refine(
    (value) => value === '' || isValidKeralaDistrict(value),
    'District must be one of the 14 approved Kerala districts.',
  );

const uuidItemSchema = z.string().trim().pipe(z.uuid('Must be a valid UUID.'));

export const createPlayerProfileFormSchema = z
  .object({
    experienceYears: optionalExperienceInputSchema,
    district: optionalDistrictInputSchema,
    isDiscoverable: z.boolean(),
    selectedPositionIds: z.array(uuidItemSchema),
    primaryPositionId: z.string(),
    selectedSkillIds: z.array(uuidItemSchema),
  })
  .superRefine((values, ctx) => {
    const uniquePositions = new Set(values.selectedPositionIds);
    if (uniquePositions.size !== values.selectedPositionIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['selectedPositionIds'],
        message: 'Duplicate playing positions are not allowed.',
      });
    }

    if (
      values.primaryPositionId &&
      !uniquePositions.has(values.primaryPositionId)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['primaryPositionId'],
        message: 'Primary position must be one of your selected positions.',
      });
    }

    const uniqueSkills = new Set(values.selectedSkillIds);
    if (uniqueSkills.size !== values.selectedSkillIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['selectedSkillIds'],
        message: 'Duplicate football skills are not allowed.',
      });
    }
  });

export const editPlayerProfileFormSchema = z.object({
  experienceYears: optionalExperienceInputSchema,
  district: optionalDistrictInputSchema,
});

export const addPlayerPositionSchema = z.object({
  positionId: uuidItemSchema,
  isPrimary: z.boolean().optional().default(false),
});

export const addPlayerSkillSchema = z.object({
  skillId: uuidItemSchema,
});

export const playerUserIdParamSchema = z
  .string()
  .trim()
  .pipe(z.uuid('User ID must be a valid UUID.'));

export function parseExperienceYearsValue(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  return Number.parseInt(trimmed, 10);
}

export function buildCreatePlayerProfilePayload(
  values: CreatePlayerProfileFormValues,
): CreatePlayerProfileRequest {
  const experienceYears = parseExperienceYearsValue(values.experienceYears);
  const district = values.district === '' ? null : values.district;
  const uniquePositionIds = Array.from(new Set(values.selectedPositionIds));
  const uniqueSkillIds = Array.from(new Set(values.selectedSkillIds));

  return {
    experienceYears,
    district,
    isDiscoverable: values.isDiscoverable,
    ...(uniquePositionIds.length > 0
      ? {
          positions: uniquePositionIds.map((positionId) => ({
            positionId,
            isPrimary: values.primaryPositionId === positionId,
          })),
        }
      : {}),
    ...(uniqueSkillIds.length > 0 ? { skillIds: uniqueSkillIds } : {}),
  };
}

export function toEditPlayerProfileFormValues(
  profile: OwnPlayerProfile,
): EditPlayerProfileFormValues {
  return {
    experienceYears:
      profile.experienceYears !== null ? String(profile.experienceYears) : '',
    district: profile.district ?? '',
  };
}

export function buildUpdatePlayerProfileDiff(
  values: EditPlayerProfileFormValues,
  baseline: OwnPlayerProfile,
): UpdateOwnPlayerProfileRequest | null {
  const nextExperience = parseExperienceYearsValue(values.experienceYears);
  const nextDistrict: KeralaDistrict | null =
    values.district === '' ? null : values.district;

  const diff: UpdateOwnPlayerProfileRequest = {};

  if (nextExperience !== baseline.experienceYears) {
    diff.experienceYears = nextExperience;
  }

  if (nextDistrict !== baseline.district) {
    diff.district = nextDistrict;
  }

  return Object.keys(diff).length > 0 ? diff : null;
}

export function validateDiscoveryExperienceFilter(
  minExperienceInput: string,
  maxExperienceInput: string,
): {
  minExperience?: number;
  maxExperience?: number;
  error: string | null;
} {
  const minTrimmed = minExperienceInput.trim();
  const maxTrimmed = maxExperienceInput.trim();

  let minExperience: number | undefined;
  let maxExperience: number | undefined;

  if (minTrimmed !== '') {
    if (!/^\d+$/.test(minTrimmed)) {
      return {
        error: 'Minimum experience must be a non-negative whole number.',
      };
    }
    const parsedMin = Number.parseInt(minTrimmed, 10);
    if (!Number.isSafeInteger(parsedMin) || parsedMin > MAX_PLAYER_EXPERIENCE_YEARS) {
      return { error: 'Minimum experience exceeds the allowed range.' };
    }
    minExperience = parsedMin;
  }

  if (maxTrimmed !== '') {
    if (!/^\d+$/.test(maxTrimmed)) {
      return {
        error: 'Maximum experience must be a non-negative whole number.',
      };
    }
    const parsedMax = Number.parseInt(maxTrimmed, 10);
    if (!Number.isSafeInteger(parsedMax) || parsedMax > MAX_PLAYER_EXPERIENCE_YEARS) {
      return { error: 'Maximum experience exceeds the allowed range.' };
    }
    maxExperience = parsedMax;
  }

  if (
    minExperience !== undefined &&
    maxExperience !== undefined &&
    minExperience > maxExperience
  ) {
    return {
      error: 'Minimum experience must not exceed maximum experience.',
    };
  }

  return {
    ...(minExperience !== undefined ? { minExperience } : {}),
    ...(maxExperience !== undefined ? { maxExperience } : {}),
    error: null,
  };
}

export function normalizeDiscoverPlayersParams(
  params: DiscoverPlayersParams,
): DiscoverPlayersParams {
  const trimmedQ = params.q?.trim() ?? '';
  const uniquePositions = Array.from(
    new Set((params.positions ?? []).map((id) => id.trim()).filter(Boolean)),
  ).sort();
  const uniqueSkills = Array.from(
    new Set((params.skills ?? []).map((id) => id.trim()).filter(Boolean)),
  ).sort();

  const page =
    Number.isInteger(params.page) && params.page >= 1
      ? params.page
      : PLAYER_DEFAULT_PAGE;
  const limit =
    Number.isInteger(params.limit) &&
    params.limit >= 1 &&
    params.limit <= PLAYER_MAX_LIMIT
      ? params.limit
      : PLAYER_DEFAULT_LIMIT;

  return {
    page,
    limit,
    ...(trimmedQ.length > 0
      ? { q: trimmedQ.slice(0, PLAYER_SEARCH_MAX_LENGTH) }
      : {}),
    ...(uniquePositions.length > 0 ? { positions: uniquePositions } : {}),
    ...(uniqueSkills.length > 0 ? { skills: uniqueSkills } : {}),
    ...(params.minExperience !== undefined &&
    Number.isInteger(params.minExperience) &&
    params.minExperience >= 0
      ? { minExperience: params.minExperience }
      : {}),
    ...(params.maxExperience !== undefined &&
    Number.isInteger(params.maxExperience) &&
    params.maxExperience >= 0
      ? { maxExperience: params.maxExperience }
      : {}),
    ...(params.district && isValidKeralaDistrict(params.district)
      ? { district: params.district }
      : {}),
    ...(params.clubId?.trim() ? { clubId: params.clubId.trim().toLowerCase() } : {}),
  };
}

/**
 * Serializes discovery parameters for GET /api/v1/players/discover.
 * Strictly omits empty/unset fields and formats UUID lists as comma-separated
 * strings to match backend Zod query validation.
 */
export function buildDiscoverPlayersQueryObject(
  params: DiscoverPlayersParams,
): Record<string, string | number> {
  const normalized = normalizeDiscoverPlayersParams(params);
  const query: Record<string, string | number> = {
    page: normalized.page,
    limit: normalized.limit,
  };

  if (normalized.q) {
    query.q = normalized.q;
  }
  if (normalized.positions && normalized.positions.length > 0) {
    query.positions = normalized.positions.join(',');
  }
  if (normalized.skills && normalized.skills.length > 0) {
    query.skills = normalized.skills.join(',');
  }
  if (normalized.minExperience !== undefined) {
    query.minExperience = normalized.minExperience;
  }
  if (normalized.maxExperience !== undefined) {
    query.maxExperience = normalized.maxExperience;
  }
  if (normalized.district) {
    query.district = normalized.district;
  }
  if (normalized.clubId) {
    query.clubId = normalized.clubId;
  }

  return query;
}
