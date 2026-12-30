import { FileValidationFailedException } from "../../domain/exceptions/domain.exception";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IDocumentValidator } from "../interfaces/document-validator.interface";
import type {
  IFileStorageService,
  PresignedGetUrlResult,
} from "../interfaces/file-storage-service.interface";
import type { IImageValidator } from "../interfaces/image-validator.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import {
  cleanupObjectSafely,
  consumeAndReadValidatedStagingObject,
} from "./staged-media.helper";
import {
  buildFinalClubMediaObjectKey,
  buildFinalManagerProofObjectKey,
  type ClubMediaPurpose,
  IMAGE_UPLOAD_ALLOWED_MIME_TYPES,
  IMAGE_UPLOAD_MAX_BYTES,
  IMAGE_UPLOAD_MAX_HEIGHT,
  IMAGE_UPLOAD_MAX_PIXELS,
  IMAGE_UPLOAD_MAX_WIDTH,
  isManagedClubMediaKey,
  isPrivateManagerProofKey,
  isSupportedManagerProofMimeType,
  isUserOwnedStagingClubMediaKey,
  isUserOwnedStagingManagerProofKey,
  MANAGER_PROOF_MAX_BYTES,
  PRESIGNED_GET_DEFAULT_EXPIRES_IN_SECONDS,
  PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS,
  PRIVATE_PROOF_CACHE_CONTROL,
  PUBLIC_IMMUTABLE_CACHE_CONTROL,
  type ManagerProofMimeType,
} from "./upload-policy";

export interface PromoteStagedClubMediaInput {
  userId: string;
  purpose: ClubMediaPurpose;
  objectKey: string;
  uploadToken: string;
  clubId?: string;
}

export interface PromotedPublicClubMedia {
  objectKey: string;
  publicUrl: string;
  cleanupStaging: () => Promise<void>;
  rollbackPromotedObject: () => Promise<void>;
}

export interface PromoteStagedManagerProofInput {
  userId: string;
  objectKey: string;
  uploadToken: string;
}

export interface PromotedPrivateProofDocument {
  objectKey: string;
  mimeType: ManagerProofMimeType;
  cleanupStaging: () => Promise<void>;
  rollbackPromotedObject: () => Promise<void>;
}

export class ClubMediaStorageService {
  constructor(
    private readonly fileStorageService: IFileStorageService,
    private readonly imageValidator: IImageValidator,
    private readonly documentValidator: IDocumentValidator,
    private readonly uploadTokenService: IUploadTokenService,
    private readonly uploadTokenStore: IUploadTokenStore,
    private readonly logger: IAppLogger,
  ) {}

  async promoteClubMedia(
    input: PromoteStagedClubMediaInput,
  ): Promise<PromotedPublicClubMedia> {
    const { stagingKey, claims, effectiveMaxBytes, bytes } =
      await consumeAndReadValidatedStagingObject(
        {
          userId: input.userId,
          purpose: input.purpose,
          objectKey: input.objectKey,
          uploadToken: input.uploadToken,
          policyMaxBytes: IMAGE_UPLOAD_MAX_BYTES,
          expectedClubId: input.clubId,
          isValidStagingKey: (userId, objectKey) =>
            isUserOwnedStagingClubMediaKey(userId, input.purpose, objectKey),
        },
        {
          fileStorageService: this.fileStorageService,
          uploadTokenService: this.uploadTokenService,
          uploadTokenStore: this.uploadTokenStore,
          logger: this.logger,
        },
      );

    let sanitized;
    try {
      sanitized = await this.imageValidator.validateAndSanitizeProfileImage(
        bytes,
        {
          allowedMimeTypes: IMAGE_UPLOAD_ALLOWED_MIME_TYPES,
          maxSizeBytes: effectiveMaxBytes,
          maxWidth: IMAGE_UPLOAD_MAX_WIDTH,
          maxHeight: IMAGE_UPLOAD_MAX_HEIGHT,
          maxPixels: IMAGE_UPLOAD_MAX_PIXELS,
        },
      );

      if (sanitized.sourceMimeType !== claims.contentType) {
        throw new FileValidationFailedException(
          "Uploaded image content does not match the signed upload content type.",
        );
      }
    } catch (error) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        input.userId,
        "failed-club-image-validation",
      );
      throw error;
    }

    const finalObjectId = this.uploadTokenService.generateObjectId();
    const finalKey = buildFinalClubMediaObjectKey(input.purpose, finalObjectId);

    try {
      await this.fileStorageService.putObject({
        bucketKind: "public",
        objectKey: finalKey,
        body: sanitized.bytes,
        contentType: sanitized.outputMimeType,
        cacheControl: PUBLIC_IMMUTABLE_CACHE_CONTROL,
        metadata: {
          "owner-id": input.userId,
          purpose: input.purpose,
          ...(input.clubId ? { "club-id": input.clubId } : {}),
        },
      });
    } catch (error) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        input.userId,
        "cleanup-staging-after-club-promote-error",
      );
      throw error;
    }

    return {
      objectKey: finalKey,
      publicUrl: this.fileStorageService.resolvePublicUrl(finalKey),
      cleanupStaging: () =>
        cleanupObjectSafely(
          this.fileStorageService,
          this.logger,
          "private",
          stagingKey,
          input.userId,
          "cleanup-promoted-club-staging-object",
        ),
      rollbackPromotedObject: () =>
        cleanupObjectSafely(
          this.fileStorageService,
          this.logger,
          "public",
          finalKey,
          input.userId,
          "rollback-promoted-club-media",
        ),
    };
  }

  async cleanupReplacedClubMedia(
    purpose: ClubMediaPurpose,
    previousObjectKey: string | null | undefined,
    userId: string,
    currentObjectKey?: string,
  ): Promise<void> {
    if (
      !previousObjectKey ||
      previousObjectKey === currentObjectKey ||
      !isManagedClubMediaKey(purpose, previousObjectKey)
    ) {
      return;
    }

    await cleanupObjectSafely(
      this.fileStorageService,
      this.logger,
      "public",
      previousObjectKey,
      userId,
      "cleanup-replaced-club-media",
    );
  }

  async promoteManagerProofDocument(
    input: PromoteStagedManagerProofInput,
  ): Promise<PromotedPrivateProofDocument> {
    const { stagingKey, claims, effectiveMaxBytes, bytes } =
      await consumeAndReadValidatedStagingObject(
        {
          userId: input.userId,
          purpose: "MANAGER_PROOF_DOCUMENT",
          objectKey: input.objectKey,
          uploadToken: input.uploadToken,
          policyMaxBytes: MANAGER_PROOF_MAX_BYTES,
          isValidStagingKey: isUserOwnedStagingManagerProofKey,
        },
        {
          fileStorageService: this.fileStorageService,
          uploadTokenService: this.uploadTokenService,
          uploadTokenStore: this.uploadTokenStore,
          logger: this.logger,
        },
      );

    if (!isSupportedManagerProofMimeType(claims.contentType)) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        input.userId,
        "invalid-proof-claim-mime-type",
      );
      throw new FileValidationFailedException(
        "Unsupported proof document content type.",
      );
    }

    let validated;
    try {
      validated = await this.documentValidator.validateProofDocument({
        bytes,
        expectedMimeType: claims.contentType,
        maxSizeBytes: effectiveMaxBytes,
      });
    } catch (error) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        input.userId,
        "failed-proof-document-validation",
      );
      throw error;
    }

    const finalObjectId = this.uploadTokenService.generateObjectId();
    const finalKey = buildFinalManagerProofObjectKey(
      input.userId,
      finalObjectId,
      validated.mimeType,
    );

    try {
      await this.fileStorageService.putObject({
        bucketKind: "private",
        objectKey: finalKey,
        body: validated.bytes,
        contentType: validated.mimeType,
        cacheControl: PRIVATE_PROOF_CACHE_CONTROL,
        metadata: {
          "owner-id": input.userId,
          purpose: "MANAGER_PROOF_DOCUMENT",
        },
      });
    } catch (error) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        input.userId,
        "cleanup-staging-after-proof-promote-error",
      );
      throw error;
    }

    return {
      objectKey: finalKey,
      mimeType: validated.mimeType,
      cleanupStaging: () =>
        cleanupObjectSafely(
          this.fileStorageService,
          this.logger,
          "private",
          stagingKey,
          input.userId,
          "cleanup-promoted-proof-staging-object",
        ),
      rollbackPromotedObject: () =>
        cleanupObjectSafely(
          this.fileStorageService,
          this.logger,
          "private",
          finalKey,
          input.userId,
          "rollback-promoted-proof-document",
        ),
    };
  }

  async createPresignedProofDownloadUrl(
    proofObjectKey: string,
    expiresInSeconds = PRESIGNED_GET_DEFAULT_EXPIRES_IN_SECONDS,
  ): Promise<PresignedGetUrlResult> {
    const trimmedKey = proofObjectKey.trim();
    if (!isPrivateManagerProofKey(trimmedKey)) {
      throw new FileValidationFailedException(
        "Requested proof document object key is invalid.",
      );
    }

    if (
      !Number.isInteger(expiresInSeconds) ||
      expiresInSeconds < 1 ||
      expiresInSeconds > PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS
    ) {
      throw new FileValidationFailedException(
        `Proof download URL expiration must be between 1 and ${PRESIGNED_GET_MAX_EXPIRES_IN_SECONDS} seconds.`,
      );
    }

    return await this.fileStorageService.createPresignedGetUrl({
      bucketKind: "private",
      objectKey: trimmedKey,
      expiresInSeconds,
      responseContentDisposition: "inline",
    });
  }
}

