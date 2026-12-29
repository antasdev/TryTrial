import { z } from 'zod';
import {
  PROFILE_IMAGE_ALLOWED_MIME_TYPES,
  type OwnUserProfile,
  type ProfileFormValues,
  type ProfileImageMimeType,
  type UpdateOwnProfileRequest,
} from '../types/profile.types';
import { displayNameSchema, userNameSchema } from './auth.schemas';

export const PROFILE_IMAGE_MIN_BYTES = 1;
export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_MIN_AGE_YEARS = 13;

const ISO_DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_CHARSET_PATTERN = /^[0-9+\-\s()]+$/;

interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

function parseStrictCalendarDate(value: string): CalendarDateParts | null {
  if (!ISO_DATE_ONLY_PATTERN.test(value)) {
    return null;
  }

  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function getCurrentUtcCalendarDate(now: Date = new Date()): CalendarDateParts {
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

function isFutureCalendarDate(
  dob: CalendarDateParts,
  today: CalendarDateParts,
): boolean {
  if (dob.year !== today.year) {
    return dob.year > today.year;
  }
  if (dob.month !== today.month) {
    return dob.month > today.month;
  }
  return dob.day > today.day;
}

function calculateAgeInYearsUtc(
  dob: CalendarDateParts,
  today: CalendarDateParts,
): number {
  let age = today.year - dob.year;
  if (
    today.month < dob.month ||
    (today.month === dob.month && today.day < dob.day)
  ) {
    age -= 1;
  }
  return age;
}

function validateDateOfBirthValue(value: string, ctx: z.RefinementCtx): void {
  const parsed = parseStrictCalendarDate(value);
  if (!parsed) {
    ctx.addIssue({
      code: 'custom',
      message: 'Date of birth must be a valid YYYY-MM-DD calendar date.',
    });
    return;
  }

  const today = getCurrentUtcCalendarDate();
  if (isFutureCalendarDate(parsed, today)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Date of birth cannot be in the future.',
    });
    return;
  }

  if (calculateAgeInYearsUtc(parsed, today) < PROFILE_MIN_AGE_YEARS) {
    ctx.addIssue({
      code: 'custom',
      message: `User must be at least ${PROFILE_MIN_AGE_YEARS} years old.`,
    });
  }
}

export const profilePhoneSchema = z
  .string()
  .trim()
  .min(1, 'Phone number must not be empty.')
  .max(20, 'Phone number must not exceed 20 characters.')
  .regex(
    PHONE_CHARSET_PATTERN,
    'Phone number may contain only digits, +, spaces, hyphens, and parentheses.',
  )
  .refine((value) => /\d/.test(value), {
    message: 'Phone number must contain at least one digit.',
  });

export const profileDateOfBirthSchema = z
  .string()
  .trim()
  .superRefine(validateDateOfBirthValue);

export const profileBioSchema = z
  .string()
  .trim()
  .min(1, 'Bio must not be empty.')
  .max(500, 'Bio must not exceed 500 characters.');

export const profileLocationSchema = z
  .string()
  .trim()
  .min(1, 'Location must not be empty.')
  .max(150, 'Location must not exceed 150 characters.');

/** API-level schema mirroring backend UpdateOwnProfileRequestSchema */
export const updateOwnProfileRequestSchema = z
  .object({
    userName: userNameSchema.optional(),
    displayName: displayNameSchema.optional(),
    phoneNo: profilePhoneSchema.nullable().optional(),
    dateOfBirth: profileDateOfBirthSchema.nullable().optional(),
    bio: profileBioSchema.nullable().optional(),
    location: profileLocationSchema.nullable().optional(),
    showOnlineStatus: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.userName !== undefined ||
      data.displayName !== undefined ||
      data.phoneNo !== undefined ||
      data.dateOfBirth !== undefined ||
      data.bio !== undefined ||
      data.location !== undefined ||
      data.showOnlineStatus !== undefined,
    {
      message: 'At least one profile field must be provided.',
    },
  );

/** Form-level schema where empty strings represent cleared optional values */
export const profileFormSchema = z.object({
  userName: userNameSchema,
  displayName: displayNameSchema,
  phoneNo: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (value.length === 0) return;
      const result = profilePhoneSchema.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({ code: 'custom', message: issue.message });
        }
      }
    }),
  dateOfBirth: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (value.length === 0) return;
      validateDateOfBirthValue(value, ctx);
    }),
  bio: z
    .string()
    .trim()
    .max(500, 'Bio must not exceed 500 characters.'),
  location: z
    .string()
    .trim()
    .max(150, 'Location must not exceed 150 characters.'),
  showOnlineStatus: z.boolean(),
});

export function toProfileFormValues(
  profile: OwnUserProfile,
): ProfileFormValues {
  return {
    userName: profile.userName,
    displayName: profile.displayName,
    phoneNo: profile.phoneNo ?? '',
    dateOfBirth: profile.dateOfBirth ?? '',
    bio: profile.bio ?? '',
    location: profile.location ?? '',
    showOnlineStatus: profile.showOnlineStatus,
  };
}

function normalizeNullableString(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Computes a minimal PATCH payload containing only modified fields.
 * Converts cleared optional strings to `null` (never `""`) and returns `null` when nothing changed.
 */
export function buildUpdateProfileDiff(
  formValues: ProfileFormValues,
  originalProfile: OwnUserProfile,
): UpdateOwnProfileRequest | null {
  const diff: UpdateOwnProfileRequest = {};

  const nextUserName = formValues.userName.trim().toLowerCase();
  const prevUserName = originalProfile.userName.trim().toLowerCase();
  if (nextUserName !== prevUserName) {
    diff.userName = nextUserName;
  }

  const nextDisplayName = formValues.displayName.trim();
  const prevDisplayName = originalProfile.displayName.trim();
  if (nextDisplayName !== prevDisplayName) {
    diff.displayName = nextDisplayName;
  }

  const nextPhoneNo = normalizeNullableString(formValues.phoneNo);
  const prevPhoneNo = normalizeNullableString(originalProfile.phoneNo);
  if (nextPhoneNo !== prevPhoneNo) {
    diff.phoneNo = nextPhoneNo;
  }

  const nextDateOfBirth = normalizeNullableString(formValues.dateOfBirth);
  const prevDateOfBirth = normalizeNullableString(originalProfile.dateOfBirth);
  if (nextDateOfBirth !== prevDateOfBirth) {
    diff.dateOfBirth = nextDateOfBirth;
  }

  const nextBio = normalizeNullableString(formValues.bio);
  const prevBio = normalizeNullableString(originalProfile.bio);
  if (nextBio !== prevBio) {
    diff.bio = nextBio;
  }

  const nextLocation = normalizeNullableString(formValues.location);
  const prevLocation = normalizeNullableString(originalProfile.location);
  if (nextLocation !== prevLocation) {
    diff.location = nextLocation;
  }

  if (formValues.showOnlineStatus !== originalProfile.showOnlineStatus) {
    diff.showOnlineStatus = formValues.showOnlineStatus;
  }

  return Object.keys(diff).length > 0 ? diff : null;
}

export function isSupportedProfileImageMimeType(
  mimeType: string,
): mimeType is ProfileImageMimeType {
  return (PROFILE_IMAGE_ALLOWED_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}

export type ProfileImageValidationResult =
  | { valid: true; contentType: ProfileImageMimeType; fileSize: number }
  | { valid: false; error: string };

export function validateProfileImageFile(
  file: Pick<File, 'size' | 'type'>,
): ProfileImageValidationResult {
  if (!Number.isInteger(file.size) || file.size < PROFILE_IMAGE_MIN_BYTES) {
    return {
      valid: false,
      error: 'Selected image file cannot be empty.',
    };
  }

  if (file.size > PROFILE_IMAGE_MAX_BYTES) {
    return {
      valid: false,
      error: 'Profile image must not exceed 5 MB.',
    };
  }

  const normalizedMime = file.type.trim().toLowerCase();
  if (!isSupportedProfileImageMimeType(normalizedMime)) {
    return {
      valid: false,
      error: 'Supported profile image formats are JPEG, PNG, and WebP.',
    };
  }

  return {
    valid: true,
    contentType: normalizedMime,
    fileSize: file.size,
  };
}
