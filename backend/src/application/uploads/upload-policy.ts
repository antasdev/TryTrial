export const UPLOAD_PURPOSES = [
  "USER_PROFILE_IMAGE",
  "MANAGER_PROOF_DOCUMENT",
  "CLUB_LOGO",
  "CLUB_COVER_IMAGE",
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const IMAGE_UPLOAD_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type ImageUploadMimeType =
  (typeof IMAGE_UPLOAD_ALLOWED_MIME_TYPES)[number];

export const PROFILE_IMAGE_ALLOWED_MIME_TYPES = IMAGE_UPLOAD_ALLOWED_MIME_TYPES;
export type ProfileImageMimeType = ImageUploadMimeType;

export const MANAGER_PROOF_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;
export type ManagerProofMimeType =
  (typeof MANAGER_PROOF_ALLOWED_MIME_TYPES)[number];

export const IMAGE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_IMAGE_MAX_BYTES = IMAGE_UPLOAD_MAX_BYTES;
export const MANAGER_PROOF_MAX_BYTES = 10 * 1024 * 1024;

export const IMAGE_UPLOAD_MAX_WIDTH = 4096;
export const IMAGE_UPLOAD_MAX_HEIGHT = 4096;
export const IMAGE_UPLOAD_MAX_PIXELS = 4096 * 4096;

export const PROFILE_IMAGE_MAX_WIDTH = IMAGE_UPLOAD_MAX_WIDTH;
export const PROFILE_IMAGE_MAX_HEIGHT = IMAGE_UPLOAD_MAX_HEIGHT;
export const PROFILE_IMAGE_MAX_PIXELS = IMAGE_UPLOAD_MAX_PIXELS;

export const PRESIGN_EXPIRES_IN_SECONDS = 300;
export const PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS = 300;
export const PRESIGNED_GET_DEFAULT_EXPIRES_IN_SECONDS = 300;

export const PUBLIC_IMMUTABLE_CACHE_CONTROL =
  "public, max-age=31536000, immutable";
export const PROFILE_IMAGE_CACHE_CONTROL = PUBLIC_IMMUTABLE_CACHE_CONTROL;
export const PRIVATE_PROOF_CACHE_CONTROL = "private, no-store";

export type ClubMediaPurpose = "CLUB_LOGO" | "CLUB_COVER_IMAGE";

export interface UploadPurposePolicy {
  allowedMimeTypes: readonly string[];
  maxFileSizeBytes: number;
  maxSizeLabel: string;
}

export const UPLOAD_PURPOSE_POLICIES: Record<
  UploadPurpose,
  UploadPurposePolicy
> = {
  USER_PROFILE_IMAGE: {
    allowedMimeTypes: IMAGE_UPLOAD_ALLOWED_MIME_TYPES,
    maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
    maxSizeLabel: "5 MB",
  },
  CLUB_LOGO: {
    allowedMimeTypes: IMAGE_UPLOAD_ALLOWED_MIME_TYPES,
    maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
    maxSizeLabel: "5 MB",
  },
  CLUB_COVER_IMAGE: {
    allowedMimeTypes: IMAGE_UPLOAD_ALLOWED_MIME_TYPES,
    maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
    maxSizeLabel: "5 MB",
  },
  MANAGER_PROOF_DOCUMENT: {
    allowedMimeTypes: MANAGER_PROOF_ALLOWED_MIME_TYPES,
    maxFileSizeBytes: MANAGER_PROOF_MAX_BYTES,
    maxSizeLabel: "10 MB",
  },
};

const MIME_TYPE_TO_EXTENSION: Record<
  ImageUploadMimeType | ManagerProofMimeType,
  string
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const CLUB_MEDIA_NAMESPACE_SEGMENTS: Record<
  ClubMediaPurpose,
  { stagingSegment: string; publicSegment: string }
> = {
  CLUB_LOGO: { stagingSegment: "club-logos", publicSegment: "logos" },
  CLUB_COVER_IMAGE: { stagingSegment: "club-covers", publicSegment: "covers" },
};

const SAFE_PUBLIC_USER_IMAGE_KEY_PATTERN =
  /^public\/users\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

const SAFE_STAGING_USER_IMAGE_KEY_PATTERN =
  /^staging\/users\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

const SAFE_STAGING_MANAGER_PROOF_KEY_PATTERN =
  /^staging\/manager-proofs\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(pdf|jpg|jpeg|png)$/;

const SAFE_PRIVATE_MANAGER_PROOF_KEY_PATTERN =
  /^private\/manager-proofs\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(pdf|jpg|jpeg|png)$/;

const SAFE_STAGING_CLUB_LOGO_KEY_PATTERN =
  /^staging\/users\/[0-9a-f-]{36}\/club-logos\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

const SAFE_STAGING_CLUB_COVER_KEY_PATTERN =
  /^staging\/users\/[0-9a-f-]{36}\/club-covers\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

const SAFE_PUBLIC_CLUB_LOGO_KEY_PATTERN =
  /^public\/clubs\/logos\/[a-zA-Z0-9_-]+\.webp$/;

const SAFE_PUBLIC_CLUB_COVER_KEY_PATTERN =
  /^public\/clubs\/covers\/[a-zA-Z0-9_-]+\.webp$/;

function hasUnsafeKeyCharacters(objectKey: string): boolean {
  return !objectKey || objectKey.includes("..") || objectKey.includes("\\");
}

export function isSupportedImageMimeType(
  mimeType: string,
): mimeType is ImageUploadMimeType {
  return (IMAGE_UPLOAD_ALLOWED_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}

export const isSupportedProfileImageMimeType = isSupportedImageMimeType;

export function isSupportedManagerProofMimeType(
  mimeType: string,
): mimeType is ManagerProofMimeType {
  return (MANAGER_PROOF_ALLOWED_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}

export function isClubMediaPurpose(
  purpose: UploadPurpose,
): purpose is ClubMediaPurpose {
  return purpose === "CLUB_LOGO" || purpose === "CLUB_COVER_IMAGE";
}

export function buildStagingProfileImageObjectKey(
  userId: string,
  objectId: string,
  mimeType: ImageUploadMimeType,
): string {
  const extension = MIME_TYPE_TO_EXTENSION[mimeType];
  return `staging/users/${userId}/${objectId}.${extension}`;
}

export function buildFinalProfileImageObjectKey(
  userId: string,
  objectId: string,
): string {
  return `public/users/${userId}/${objectId}.webp`;
}

export function buildStagingManagerProofObjectKey(
  userId: string,
  objectId: string,
  mimeType: ManagerProofMimeType,
): string {
  const extension = MIME_TYPE_TO_EXTENSION[mimeType];
  return `staging/manager-proofs/${userId}/${objectId}.${extension}`;
}

export function buildFinalManagerProofObjectKey(
  userId: string,
  objectId: string,
  mimeType: ManagerProofMimeType,
): string {
  const extension = MIME_TYPE_TO_EXTENSION[mimeType];
  return `private/manager-proofs/${userId}/${objectId}.${extension}`;
}

export function buildStagingClubMediaObjectKey(
  userId: string,
  purpose: ClubMediaPurpose,
  objectId: string,
  mimeType: ImageUploadMimeType,
): string {
  const extension = MIME_TYPE_TO_EXTENSION[mimeType];
  const segment = CLUB_MEDIA_NAMESPACE_SEGMENTS[purpose].stagingSegment;
  return `staging/users/${userId}/${segment}/${objectId}.${extension}`;
}

export function buildFinalClubMediaObjectKey(
  purpose: ClubMediaPurpose,
  objectId: string,
): string {
  const segment = CLUB_MEDIA_NAMESPACE_SEGMENTS[purpose].publicSegment;
  return `public/clubs/${segment}/${objectId}.webp`;
}

export function buildStagingObjectKey(
  userId: string,
  purpose: UploadPurpose,
  objectId: string,
  mimeType: ImageUploadMimeType | ManagerProofMimeType,
): string {
  if (purpose === "USER_PROFILE_IMAGE") {
    return buildStagingProfileImageObjectKey(
      userId,
      objectId,
      mimeType as ImageUploadMimeType,
    );
  }

  if (purpose === "MANAGER_PROOF_DOCUMENT") {
    return buildStagingManagerProofObjectKey(
      userId,
      objectId,
      mimeType as ManagerProofMimeType,
    );
  }

  return buildStagingClubMediaObjectKey(
    userId,
    purpose,
    objectId,
    mimeType as ImageUploadMimeType,
  );
}

export function isUserOwnedStagingProfileImageKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return (
    objectKey.startsWith(`staging/users/${userId}/`) &&
    SAFE_STAGING_USER_IMAGE_KEY_PATTERN.test(objectKey)
  );
}

export function isUserOwnedProfileImageKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return (
    objectKey.startsWith(`public/users/${userId}/`) &&
    SAFE_PUBLIC_USER_IMAGE_KEY_PATTERN.test(objectKey)
  );
}

export function isUserOwnedStagingManagerProofKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return (
    objectKey.startsWith(`staging/manager-proofs/${userId}/`) &&
    SAFE_STAGING_MANAGER_PROOF_KEY_PATTERN.test(objectKey)
  );
}

export function isUserOwnedPrivateManagerProofKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return (
    objectKey.startsWith(`private/manager-proofs/${userId}/`) &&
    SAFE_PRIVATE_MANAGER_PROOF_KEY_PATTERN.test(objectKey)
  );
}

export function isPrivateManagerProofKey(objectKey: string): boolean {
  if (hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return SAFE_PRIVATE_MANAGER_PROOF_KEY_PATTERN.test(objectKey);
}

export function isUserOwnedStagingClubMediaKey(
  userId: string,
  purpose: ClubMediaPurpose,
  objectKey: string,
): boolean {
  if (!userId || hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  if (purpose === "CLUB_LOGO") {
    return (
      objectKey.startsWith(`staging/users/${userId}/club-logos/`) &&
      SAFE_STAGING_CLUB_LOGO_KEY_PATTERN.test(objectKey)
    );
  }
  return (
    objectKey.startsWith(`staging/users/${userId}/club-covers/`) &&
    SAFE_STAGING_CLUB_COVER_KEY_PATTERN.test(objectKey)
  );
}

export function isManagedClubMediaKey(
  purpose: ClubMediaPurpose,
  objectKey: string,
): boolean {
  if (hasUnsafeKeyCharacters(objectKey)) {
    return false;
  }
  return purpose === "CLUB_LOGO"
    ? SAFE_PUBLIC_CLUB_LOGO_KEY_PATTERN.test(objectKey)
    : SAFE_PUBLIC_CLUB_COVER_KEY_PATTERN.test(objectKey);
}

export function isExternalHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export function resolvePublicMediaUrl(
  value: string | null,
  publicBaseUrl?: string | null,
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (isExternalHttpUrl(trimmed)) {
    return trimmed;
  }

  const cleanKey = trimmed.replace(/^\/+/, "");
  const lowerKey = cleanKey.toLowerCase();
  if (
    lowerKey === "private" ||
    lowerKey.startsWith("private/") ||
    lowerKey === "staging" ||
    lowerKey.startsWith("staging/")
  ) {
    return null;
  }

  const normalizedBase = publicBaseUrl?.trim().replace(/\/+$/, "");
  if (!normalizedBase) {
    return cleanKey;
  }

  return `${normalizedBase}/${cleanKey}`;
}
