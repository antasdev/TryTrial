export const UPLOAD_PURPOSES = ["USER_PROFILE_IMAGE"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const PROFILE_IMAGE_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type ProfileImageMimeType =
  (typeof PROFILE_IMAGE_ALLOWED_MIME_TYPES)[number];

export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_IMAGE_MAX_WIDTH = 4096;
export const PROFILE_IMAGE_MAX_HEIGHT = 4096;
export const PROFILE_IMAGE_MAX_PIXELS = 4096 * 4096;
export const PRESIGN_EXPIRES_IN_SECONDS = 300;
export const PROFILE_IMAGE_CACHE_CONTROL =
  "public, max-age=31536000, immutable";

const MIME_TYPE_TO_EXTENSION: Record<ProfileImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const SAFE_PUBLIC_OBJECT_KEY_PATTERN =
  /^public\/users\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

const SAFE_STAGING_OBJECT_KEY_PATTERN =
  /^staging\/users\/[0-9a-f-]{36}\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/;

export function isSupportedProfileImageMimeType(
  mimeType: string,
): mimeType is ProfileImageMimeType {
  return (PROFILE_IMAGE_ALLOWED_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}

export function buildStagingProfileImageObjectKey(
  userId: string,
  objectId: string,
  mimeType: ProfileImageMimeType,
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

export function isUserOwnedStagingProfileImageKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || !objectKey) {
    return false;
  }
  if (objectKey.includes("..") || objectKey.includes("\\")) {
    return false;
  }
  return (
    objectKey.startsWith(`staging/users/${userId}/`) &&
    SAFE_STAGING_OBJECT_KEY_PATTERN.test(objectKey)
  );
}

export function isUserOwnedProfileImageKey(
  userId: string,
  objectKey: string,
): boolean {
  if (!userId || !objectKey) {
    return false;
  }
  if (objectKey.includes("..") || objectKey.includes("\\")) {
    return false;
  }
  return (
    objectKey.startsWith(`public/users/${userId}/`) &&
    SAFE_PUBLIC_OBJECT_KEY_PATTERN.test(objectKey)
  );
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
