import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OwnUserProfile, ProfileFormValues } from '../types/profile.types';
import {
  buildUpdateProfileDiff,
  PROFILE_IMAGE_MAX_BYTES,
  profileFormSchema,
  toProfileFormValues,
  updateOwnProfileRequestSchema,
  validateProfileImageFile,
} from './profile.schemas';

const baseProfile: OwnUserProfile = {
  id: 'profile-uuid-1',
  userName: 'rahul_kerala',
  displayName: 'Rahul Menon',
  phoneNo: '+91 98765 43210',
  dateOfBirth: '2002-05-14',
  profileImage: 'https://cdn.example.com/public/users/u1/img.webp',
  bio: 'Midfielder from Ernakulam',
  location: 'Kochi, Kerala',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T06:30:00.000Z',
};

describe('profile.schemas', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('updateOwnProfileRequestSchema', () => {
    it('validates userName and displayName matching backend rules', () => {
      const parsed = updateOwnProfileRequestSchema.parse({
        userName: '  Arjun_Nair07  ',
        displayName: "  Mary-Jane O'Connor  ",
      });
      expect(parsed).toEqual({
        userName: 'arjun_nair07',
        displayName: "Mary-Jane O'Connor",
      });

      expect(
        updateOwnProfileRequestSchema.safeParse({ userName: '123456' }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ userName: 'ab' }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ userName: 'a'.repeat(51) })
          .success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ userName: 'bad name' })
          .success,
      ).toBe(false);

      expect(
        updateOwnProfileRequestSchema.safeParse({ displayName: 'José García' })
          .success,
      ).toBe(true);
      expect(
        updateOwnProfileRequestSchema.safeParse({ displayName: 'A' }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ displayName: '123456' })
          .success,
      ).toBe(false);
    });

    it('validates phoneNo, bio, location, nullable fields, and rejects unsupported/empty payloads', () => {
      expect(
        updateOwnProfileRequestSchema.safeParse({
          phoneNo: null,
          dateOfBirth: null,
          bio: null,
          location: null,
        }).success,
      ).toBe(true);

      // Nullable fields still reject empty strings when non-null
      expect(
        updateOwnProfileRequestSchema.safeParse({ phoneNo: '' }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ phoneNo: '---' }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ phoneNo: '1'.repeat(21) })
          .success,
      ).toBe(false);

      expect(
        updateOwnProfileRequestSchema.safeParse({ bio: 'a'.repeat(500) })
          .success,
      ).toBe(true);
      expect(
        updateOwnProfileRequestSchema.safeParse({ bio: 'a'.repeat(501) })
          .success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ bio: '' }).success,
      ).toBe(false);

      expect(
        updateOwnProfileRequestSchema.safeParse({ location: 'a'.repeat(150) })
          .success,
      ).toBe(true);
      expect(
        updateOwnProfileRequestSchema.safeParse({ location: 'a'.repeat(151) })
          .success,
      ).toBe(false);

      // Rejects empty object and non-editable fields (.strict)
      expect(updateOwnProfileRequestSchema.safeParse({}).success).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({
          email: 'hack@example.com',
        }).success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ userName: null }).success,
      ).toBe(false);
    });

    it('enforces strict calendar dateOfBirth and UTC minimum age 13', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-28T00:30:00.000Z'));

      // Exact 13th birthday in UTC passes
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '2013-12-28' })
          .success,
      ).toBe(true);
      // One day younger fails
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '2013-12-29' })
          .success,
      ).toBe(false);
      // Future date fails
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '2026-12-29' })
          .success,
      ).toBe(false);
      // Impossible calendar dates fail
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '2026-02-29' })
          .success,
      ).toBe(false);
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '1899-12-31' })
          .success,
      ).toBe(false);
      // Leap day 2000 passes
      expect(
        updateOwnProfileRequestSchema.safeParse({ dateOfBirth: '2000-02-29' })
          .success,
      ).toBe(true);
    });
  });

  describe('profileFormSchema, toProfileFormValues & buildUpdateProfileDiff', () => {
    it('maps nullable profile fields cleanly for HTML form controls and allows cleared optional inputs', () => {
      const formDefaults = toProfileFormValues({
        ...baseProfile,
        phoneNo: null,
        dateOfBirth: null,
        bio: null,
        location: null,
      });

      expect(formDefaults).toEqual({
        userName: 'rahul_kerala',
        displayName: 'Rahul Menon',
        phoneNo: '',
        dateOfBirth: '',
        bio: '',
        location: '',
        showOnlineStatus: true,
      });
      expect(profileFormSchema.safeParse(formDefaults).success).toBe(true);
    });

    it('returns null when no fields changed and includes only changed fields when modified', () => {
      const unchanged: ProfileFormValues = toProfileFormValues(baseProfile);
      expect(buildUpdateProfileDiff(unchanged, baseProfile)).toBeNull();

      // Whitespace / case-equivalent changes should also yield null
      expect(
        buildUpdateProfileDiff(
          {
            ...unchanged,
            userName: '  RAHUL_KERALA  ',
            displayName: '  Rahul Menon ',
          },
          baseProfile,
        ),
      ).toBeNull();

      const changed = buildUpdateProfileDiff(
        {
          ...unchanged,
          displayName: '  Rahul K. Menon  ',
          showOnlineStatus: false,
        },
        baseProfile,
      );

      expect(changed).toEqual({
        displayName: 'Rahul K. Menon',
        showOnlineStatus: false,
      });
    });

    it('converts cleared optional fields to null and omits unchanged null fields', () => {
      const profileWithNullLocation: OwnUserProfile = {
        ...baseProfile,
        location: null,
      };
      const formValues = toProfileFormValues(profileWithNullLocation);

      const diff = buildUpdateProfileDiff(
        {
          ...formValues,
          phoneNo: '   ',
          dateOfBirth: '',
          bio: '   ',
          location: '   ',
        },
        profileWithNullLocation,
      );

      expect(diff).toEqual({
        phoneNo: null,
        dateOfBirth: null,
        bio: null,
      });
      expect('location' in (diff ?? {})).toBe(false);
    });
  });

  describe('validateProfileImageFile', () => {
    it('accepts JPEG, PNG, and WebP between 1 byte and 5 MB', () => {
      expect(
        validateProfileImageFile({ type: 'image/jpeg', size: 1 }),
      ).toEqual({
        valid: true,
        contentType: 'image/jpeg',
        fileSize: 1,
      });
      expect(
        validateProfileImageFile({
          type: 'IMAGE/PNG',
          size: PROFILE_IMAGE_MAX_BYTES,
        }),
      ).toEqual({
        valid: true,
        contentType: 'image/png',
        fileSize: PROFILE_IMAGE_MAX_BYTES,
      });
      expect(
        validateProfileImageFile({ type: 'image/webp', size: 2048 }),
      ).toEqual({
        valid: true,
        contentType: 'image/webp',
        fileSize: 2048,
      });
    });

    it('rejects empty, oversized, and unsupported file types', () => {
      expect(
        validateProfileImageFile({ type: 'image/jpeg', size: 0 }).valid,
      ).toBe(false);
      expect(
        validateProfileImageFile({
          type: 'image/png',
          size: PROFILE_IMAGE_MAX_BYTES + 1,
        }).valid,
      ).toBe(false);
      expect(
        validateProfileImageFile({ type: 'image/gif', size: 1024 }).valid,
      ).toBe(false);
      expect(
        validateProfileImageFile({ type: 'image/svg+xml', size: 1024 }).valid,
      ).toBe(false);
    });
  });
});
