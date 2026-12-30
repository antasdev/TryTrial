import { z } from 'zod';
import {
  CLUB_IMAGE_ALLOWED_MIME_TYPES,
  CLUB_IMAGE_MAX_SIZE_BYTES,
  PROOF_DOCUMENT_ALLOWED_MIME_TYPES,
  PROOF_DOCUMENT_MAX_SIZE_BYTES,
} from '../types/club.types';
import { KERALA_DISTRICTS, type KeralaDistrict } from '../types/player.types';
import { userNameSchema } from './auth.schemas';

const DISTRICT_ENUM_VALUES = KERALA_DISTRICTS as unknown as [
  KeralaDistrict,
  ...KeralaDistrict[],
];

const PHONE_NUMBER_PATTERN = /^[0-9+\-\s()]+$/;

const optionalTrimmedTextSchema = (label: string, maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength, `${label} must not exceed ${maxLength} characters.`);

const optionalContactPhoneSchema = z
  .string()
  .trim()
  .max(20, 'Contact phone must not exceed 20 characters.')
  .refine(
    (value) => value === '' || PHONE_NUMBER_PATTERN.test(value),
    'Contact phone may contain only digits, +, spaces, hyphens, and parentheses.',
  )
  .refine(
    (value) => value === '' || /\d/.test(value),
    'Contact phone must contain at least one digit.',
  );

const optionalContactEmailSchema = z
  .string()
  .trim()
  .max(255, 'Contact email must not exceed 255 characters.')
  .refine(
    (value) => value === '' || z.email().safeParse(value).success,
    'Contact email must be a valid email address.',
  );

export const managerApplicationFormSchema = z.object({
  proposedClubName: z
    .string()
    .trim()
    .min(2, 'Proposed club name must be at least 2 characters.')
    .max(150, 'Proposed club name must not exceed 150 characters.'),
  proposedLocation: z
    .string()
    .trim()
    .min(2, 'Proposed location must be at least 2 characters.')
    .max(150, 'Proposed location must not exceed 150 characters.'),
  proposedDistrict: z.enum(DISTRICT_ENUM_VALUES, {
    error: 'Please select one of the 14 Kerala districts.',
  }),
  reason: optionalTrimmedTextSchema('Application reason', 2000),
  proposedDescription: optionalTrimmedTextSchema('Proposed description', 2000),
  proposedContactEmail: optionalContactEmailSchema,
  proposedContactPhone: optionalContactPhoneSchema,
});

export type ManagerApplicationFormValues = z.infer<
  typeof managerApplicationFormSchema
>;

export const createClubFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Club name must be at least 2 characters.')
    .max(150, 'Club name must not exceed 150 characters.'),
  location: z
    .string()
    .trim()
    .min(2, 'Club location must be at least 2 characters.')
    .max(150, 'Club location must not exceed 150 characters.'),
  district: z.enum(DISTRICT_ENUM_VALUES, {
    error: 'Please select one of the 14 Kerala districts.',
  }),
  description: optionalTrimmedTextSchema('Club description', 2000),
  contactEmail: optionalContactEmailSchema,
  contactPhone: optionalContactPhoneSchema,
});

export type CreateClubFormValues = z.infer<typeof createClubFormSchema>;

export const updateClubFormSchema = z.object({
  location: z
    .string()
    .trim()
    .min(2, 'Club location must be at least 2 characters.')
    .max(150, 'Club location must not exceed 150 characters.'),
  description: optionalTrimmedTextSchema('Club description', 2000),
  contactEmail: optionalContactEmailSchema,
  contactPhone: optionalContactPhoneSchema,
});

export type UpdateClubFormValues = z.infer<typeof updateClubFormSchema>;

export const inviteUserFormSchema = z.object({
  username: userNameSchema,
});

export type InviteUserFormValues = z.infer<typeof inviteUserFormSchema>;

export const removeMemberFormSchema = z.object({
  removalReason: optionalTrimmedTextSchema('Removal reason', 500),
});

export type RemoveMemberFormValues = z.infer<typeof removeMemberFormSchema>;

export const initiateTransferFormSchema = z.object({
  newManagerId: z
    .string()
    .trim()
    .pipe(z.uuid('Please select an active player to transfer leadership to.')),
});

export type InitiateTransferFormValues = z.infer<
  typeof initiateTransferFormSchema
>;

export const rejectManagerApplicationFormSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(1, 'Rejection reason is required.')
    .max(1000, 'Rejection reason must not exceed 1000 characters.'),
});

export type RejectManagerApplicationFormValues = z.infer<
  typeof rejectManagerApplicationFormSchema
>;

export function validateProofDocumentFile(file: File | null | undefined): {
  valid: boolean;
  error?: string;
} {
  if (!file) {
    return {
      valid: false,
      error: 'Supporting proof document (PDF, JPG, or PNG) is required.',
    };
  }
  const normalizedType = file.type.toLowerCase();
  if (
    !(PROOF_DOCUMENT_ALLOWED_MIME_TYPES as readonly string[]).includes(
      normalizedType,
    )
  ) {
    return {
      valid: false,
      error: 'Proof document must be a PDF, JPEG, or PNG file.',
    };
  }
  if (file.size <= 0 || file.size > PROOF_DOCUMENT_MAX_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Proof document must be between 1 byte and 10 MB.',
    };
  }
  return { valid: true };
}

export function validateClubImageFile(file: File | null | undefined): {
  valid: boolean;
  error?: string;
} {
  if (!file) {
    return { valid: false, error: 'Please select an image file.' };
  }
  const normalizedType = file.type.toLowerCase();
  if (
    !(CLUB_IMAGE_ALLOWED_MIME_TYPES as readonly string[]).includes(
      normalizedType,
    )
  ) {
    return {
      valid: false,
      error: 'Club image must be JPEG, PNG, or WebP.',
    };
  }
  if (file.size <= 0 || file.size > CLUB_IMAGE_MAX_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Club image must be between 1 byte and 5 MB.',
    };
  }
  return { valid: true };
}
