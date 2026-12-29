import type { AccountStatus } from './auth.types';

export const UPLOAD_PURPOSE = {
  USER_PROFILE_IMAGE: 'USER_PROFILE_IMAGE',
} as const;

export type UploadPurpose =
  (typeof UPLOAD_PURPOSE)[keyof typeof UPLOAD_PURPOSE];

export const PROFILE_IMAGE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type ProfileImageMimeType =
  (typeof PROFILE_IMAGE_ALLOWED_MIME_TYPES)[number];

/** Exact profile payload returned by GET /api/v1/users/me/profile */
export interface OwnUserProfile {
  id: string;
  userName: string;
  displayName: string;
  phoneNo: string | null;
  dateOfBirth: string | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: string | null;
}

/** Exact editable fields accepted by PATCH /api/v1/users/me/profile */
export interface UpdateOwnProfileRequest {
  userName?: string;
  displayName?: string;
  phoneNo?: string | null;
  dateOfBirth?: string | null;
  bio?: string | null;
  location?: string | null;
  showOnlineStatus?: boolean;
}

/** HTML form representation used by React Hook Form on the frontend */
export interface ProfileFormValues {
  userName: string;
  displayName: string;
  phoneNo: string;
  dateOfBirth: string;
  bio: string;
  location: string;
  showOnlineStatus: boolean;
}

/** Exact request accepted by POST /api/v1/uploads/presign */
export interface PresignUploadRequest {
  purpose: UploadPurpose;
  contentType: ProfileImageMimeType;
  fileSize: number;
}

/** Exact response data returned by POST /api/v1/uploads/presign */
export interface PresignUploadResult {
  uploadMethod: 'POST';
  uploadUrl: string;
  fields: Record<string, string>;
  objectKey: string;
  uploadToken: string;
  expiresInSeconds: number;
}

/** Exact request accepted by PATCH /api/v1/users/me/profile/image */
export interface UpdateOwnProfileImageRequest {
  objectKey: string;
  uploadToken: string;
}

/** Exact response data returned by PATCH /api/v1/users/me/profile/image */
export interface UpdateOwnProfileImageResult {
  profileImageKey: string;
  profileImageUrl: string;
}

/** Exact response data returned by POST /api/v1/users/me/deactivate */
export interface DeactivateOwnAccountResult {
  status: Extract<AccountStatus, 'INACTIVE'>;
}

export type ErasureLifecycleStatus = 'PENDING' | 'CANCELLED' | 'COMPLETED';

/** Exact response data returned by POST /api/v1/users/me/erasure-request */
export interface RequestAccountErasureResult {
  status: Extract<AccountStatus, 'INACTIVE'>;
  erasureStatus: Extract<ErasureLifecycleStatus, 'PENDING'>;
  erasureRequestedAt: string;
  erasureScheduledAt: string;
  erasureActionToken: string;
}

/** Exact request body accepted by status and cancel endpoints */
export interface ErasureActionTokenRequest {
  erasureActionToken: string;
}

/** Exact response data returned by POST /api/v1/users/me/erasure-request/status */
export interface AccountErasureStatusResult {
  erasureStatus: ErasureLifecycleStatus;
  erasureRequestedAt: string | null;
  erasureScheduledAt: string | null;
  erasureCancelledAt: string | null;
  erasureCompletedAt: string | null;
}

/** Exact response data returned by POST /api/v1/users/me/erasure-request/cancel */
export interface CancelAccountErasureResult {
  erasureStatus: Extract<ErasureLifecycleStatus, 'CANCELLED'>;
  erasureCancelledAt: string;
  accountStatus: AccountStatus;
}

export interface AccountErasurePendingErrorDetails {
  erasureRequestedAt: string;
  erasureScheduledAt: string;
  erasureActionToken?: string;
}

/** Strictly in-memory erasure session state (never written to web storage) */
export interface AccountErasureSession {
  erasureActionToken: string | null;
  erasureRequestedAt: string | null;
  erasureScheduledAt: string | null;
  erasureStatus: ErasureLifecycleStatus | null;
  erasureCancelledAt: string | null;
  erasureCompletedAt: string | null;
  accountStatus: AccountStatus | null;
}
