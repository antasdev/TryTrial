import {
  FileValidationFailedException,
  UploadAuthorizationException,
} from "../../domain/exceptions/domain.exception";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type {
  IFileStorageService,
  StorageBucketKind,
} from "../interfaces/file-storage-service.interface";
import type {
  IUploadTokenService,
  VerifiedUploadTokenClaims,
} from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import type { UploadPurpose } from "./upload-policy";

export interface ConsumeStagingObjectInput {
  userId: string;
  purpose: UploadPurpose;
  objectKey: string;
  uploadToken: string;
  policyMaxBytes: number;
  expectedClubId?: string;
  isValidStagingKey: (userId: string, objectKey: string) => boolean;
}

export interface ConsumedStagingObject {
  stagingKey: string;
  claims: VerifiedUploadTokenClaims;
  effectiveMaxBytes: number;
  bytes: Uint8Array;
}

export async function consumeAndReadValidatedStagingObject(
  input: ConsumeStagingObjectInput,
  deps: {
    fileStorageService: IFileStorageService;
    uploadTokenService: IUploadTokenService;
    uploadTokenStore: IUploadTokenStore;
    logger: IAppLogger;
  },
): Promise<ConsumedStagingObject> {
  const stagingKey = input.objectKey.trim();
  const uploadToken = input.uploadToken.trim();

  if (!input.isValidStagingKey(input.userId, stagingKey)) {
    throw new UploadAuthorizationException(
      "Upload object key is invalid or does not belong to the authenticated user.",
    );
  }

  const claims = deps.uploadTokenService.verify(uploadToken);
  if (
    !claims ||
    claims.userId !== input.userId ||
    claims.purpose !== input.purpose ||
    claims.objectKey !== stagingKey ||
    (input.expectedClubId !== undefined &&
      claims.clubId !== input.expectedClubId)
  ) {
    throw new UploadAuthorizationException(
      "Upload token is invalid, expired, or does not match the submitted staging key.",
    );
  }

  const remainingTtlSeconds = Math.max(
    1,
    claims.expiresAtEpochSeconds - Math.floor(Date.now() / 1000),
  );
  const consumedOnce = await deps.uploadTokenStore.consumeOnce({
    jti: claims.jti,
    userId: input.userId,
    expiresInSeconds: remainingTtlSeconds,
  });
  if (!consumedOnce) {
    throw new UploadAuthorizationException(
      "Upload token has already been used.",
    );
  }

  const effectiveMaxBytes = Math.min(
    input.policyMaxBytes,
    claims.maxFileSizeBytes,
  );
  if (!Number.isFinite(effectiveMaxBytes) || effectiveMaxBytes < 1) {
    throw new FileValidationFailedException(
      "Uploaded file size policy is invalid.",
    );
  }

  const head = await deps.fileStorageService.headObject("private", stagingKey);
  if (!head) {
    throw new FileValidationFailedException(
      "Uploaded object was not found in staging storage.",
    );
  }

  if (
    head.metadata["owner-id"] !== input.userId ||
    head.metadata["purpose"] !== input.purpose ||
    (input.expectedClubId !== undefined &&
      head.metadata["club-id"] !== input.expectedClubId)
  ) {
    throw new UploadAuthorizationException(
      "Uploaded object metadata does not match the authenticated user.",
    );
  }

  if (
    !Number.isFinite(head.contentLength) ||
    head.contentLength < 1 ||
    head.contentLength > effectiveMaxBytes
  ) {
    await cleanupObjectSafely(
      deps.fileStorageService,
      deps.logger,
      "private",
      stagingKey,
      input.userId,
      "invalid-uploaded-object-size",
    );
    throw new FileValidationFailedException(
      "Uploaded file size exceeds the permitted upload limit.",
    );
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await deps.fileStorageService.readObjectBytes(
      "private",
      stagingKey,
      effectiveMaxBytes,
    );
  } catch (error) {
    if (error instanceof FileValidationFailedException) {
      await cleanupObjectSafely(
        deps.fileStorageService,
        deps.logger,
        "private",
        stagingKey,
        input.userId,
        "oversized-uploaded-stream",
      );
    }
    throw error;
  }

  if (!bytes) {
    throw new FileValidationFailedException(
      "Uploaded object could not be read from staging storage.",
    );
  }

  return {
    stagingKey,
    claims,
    effectiveMaxBytes,
    bytes,
  };
}

export async function cleanupObjectSafely(
  fileStorageService: IFileStorageService,
  logger: IAppLogger,
  bucketKind: StorageBucketKind,
  objectKey: string,
  userId: string,
  reason: string,
): Promise<void> {
  try {
    await fileStorageService.deleteObject(bucketKind, objectKey);
  } catch (error) {
    logger.warn("Best-effort object storage cleanup failed", {
      userId,
      bucketKind,
      objectKey,
      reason,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
}

