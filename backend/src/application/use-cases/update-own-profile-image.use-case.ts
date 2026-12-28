import {
  FileValidationFailedException,
  UploadAuthorizationException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  UpdateOwnProfileImageCommand,
  UpdateOwnProfileImageResult,
} from "../dto/update-own-profile-image.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type {
  IFileStorageService,
  StorageBucketKind,
} from "../interfaces/file-storage-service.interface";
import type { IImageValidator } from "../interfaces/image-validator.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import {
  buildFinalProfileImageObjectKey,
  isUserOwnedProfileImageKey,
  isUserOwnedStagingProfileImageKey,
  PROFILE_IMAGE_ALLOWED_MIME_TYPES,
  PROFILE_IMAGE_CACHE_CONTROL,
  PROFILE_IMAGE_MAX_BYTES,
  PROFILE_IMAGE_MAX_HEIGHT,
  PROFILE_IMAGE_MAX_PIXELS,
  PROFILE_IMAGE_MAX_WIDTH,
} from "../uploads/upload-policy";

export class UpdateOwnProfileImageUseCase {
  constructor(
    private readonly userRepository: Pick<
      IUserRepository,
      "updateOwnProfileImageByUserId"
    >,
    private readonly fileStorageService: IFileStorageService,
    private readonly imageValidator: IImageValidator,
    private readonly uploadTokenService: IUploadTokenService,
    private readonly uploadTokenStore: IUploadTokenStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: UpdateOwnProfileImageCommand,
  ): Promise<UpdateOwnProfileImageResult> {
    const stagingKey = command.objectKey.trim();
    const uploadToken = command.uploadToken.trim();

    if (!isUserOwnedStagingProfileImageKey(command.userId, stagingKey)) {
      throw new UploadAuthorizationException(
        "Upload object key is invalid or does not belong to the authenticated user.",
      );
    }

    const claims = this.uploadTokenService.verify(uploadToken);
    if (
      !claims ||
      claims.userId !== command.userId ||
      claims.purpose !== "USER_PROFILE_IMAGE" ||
      claims.objectKey !== stagingKey
    ) {
      throw new UploadAuthorizationException(
        "Upload token is invalid, expired, or does not match the submitted staging key.",
      );
    }

    const remainingTtlSeconds = Math.max(
      1,
      claims.expiresAtEpochSeconds - Math.floor(Date.now() / 1000),
    );
    const consumedOnce = await this.uploadTokenStore.consumeOnce({
      jti: claims.jti,
      userId: command.userId,
      expiresInSeconds: remainingTtlSeconds,
    });
    if (!consumedOnce) {
      throw new UploadAuthorizationException(
        "Upload token has already been used.",
      );
    }

    const effectiveMaxBytes = Math.min(
      PROFILE_IMAGE_MAX_BYTES,
      claims.maxFileSizeBytes,
    );
    if (!Number.isFinite(effectiveMaxBytes) || effectiveMaxBytes < 1) {
      throw new FileValidationFailedException(
        "Uploaded image size policy is invalid.",
      );
    }

    const head = await this.fileStorageService.headObject(
      "private",
      stagingKey,
    );
    if (!head) {
      throw new FileValidationFailedException(
        "Uploaded image object was not found in staging storage.",
      );
    }

    if (
      head.metadata["owner-id"] !== command.userId ||
      head.metadata["purpose"] !== "USER_PROFILE_IMAGE"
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
      await this.#cleanupObjectSafely(
        "private",
        stagingKey,
        command.userId,
        "invalid-uploaded-object-size",
      );
      throw new FileValidationFailedException(
        "Uploaded image size exceeds the permitted upload limit.",
      );
    }

    let bytes: Uint8Array | null;
    try {
      bytes = await this.fileStorageService.readObjectBytes(
        "private",
        stagingKey,
        effectiveMaxBytes,
      );
    } catch (error) {
      if (error instanceof FileValidationFailedException) {
        await this.#cleanupObjectSafely(
          "private",
          stagingKey,
          command.userId,
          "oversized-uploaded-stream",
        );
      }
      throw error;
    }

    if (!bytes) {
      throw new FileValidationFailedException(
        "Uploaded image object could not be read from staging storage.",
      );
    }

    let sanitized;
    try {
      sanitized = await this.imageValidator.validateAndSanitizeProfileImage(
        bytes,
        {
          allowedMimeTypes: PROFILE_IMAGE_ALLOWED_MIME_TYPES,
          maxSizeBytes: effectiveMaxBytes,
          maxWidth: PROFILE_IMAGE_MAX_WIDTH,
          maxHeight: PROFILE_IMAGE_MAX_HEIGHT,
          maxPixels: PROFILE_IMAGE_MAX_PIXELS,
        },
      );

      if (sanitized.sourceMimeType !== claims.contentType) {
        throw new FileValidationFailedException(
          "Uploaded image content does not match the signed upload content type.",
        );
      }
    } catch (error) {
      await this.#cleanupObjectSafely(
        "private",
        stagingKey,
        command.userId,
        "failed-image-validation",
      );
      throw error;
    }

    const finalObjectId = this.uploadTokenService.generateObjectId();
    const finalKey = buildFinalProfileImageObjectKey(
      command.userId,
      finalObjectId,
    );

    try {
      await this.fileStorageService.putObject({
        bucketKind: "public",
        objectKey: finalKey,
        body: sanitized.bytes,
        contentType: sanitized.outputMimeType,
        cacheControl: PROFILE_IMAGE_CACHE_CONTROL,
        metadata: {
          "owner-id": command.userId,
          purpose: "USER_PROFILE_IMAGE",
        },
      });
    } catch (error) {
      await this.#cleanupObjectSafely(
        "private",
        stagingKey,
        command.userId,
        "cleanup-staging-after-promote-error",
      );
      throw error;
    }

    let persisted;
    try {
      persisted = await this.userRepository.updateOwnProfileImageByUserId(
        command.userId,
        finalKey,
      );
    } catch (error) {
      await this.#cleanupObjectSafely(
        "public",
        finalKey,
        command.userId,
        "rollback-after-db-error",
      );
      await this.#cleanupObjectSafely(
        "private",
        stagingKey,
        command.userId,
        "cleanup-staging-after-db-error",
      );
      throw error;
    }

    if (!persisted) {
      await this.#cleanupObjectSafely(
        "public",
        finalKey,
        command.userId,
        "rollback-missing-profile",
      );
      await this.#cleanupObjectSafely(
        "private",
        stagingKey,
        command.userId,
        "cleanup-staging-missing-profile",
      );
      throw new UserProfileNotFoundException();
    }

    await this.#cleanupObjectSafely(
      "private",
      stagingKey,
      command.userId,
      "cleanup-promoted-staging-object",
    );

    const previousImage = persisted.previousProfileImage;
    if (
      previousImage &&
      previousImage !== finalKey &&
      isUserOwnedProfileImageKey(command.userId, previousImage)
    ) {
      await this.#cleanupObjectSafely(
        "public",
        previousImage,
        command.userId,
        "cleanup-replaced-profile-image",
      );
    }

    const storedKey = persisted.profile.profileImage ?? finalKey;
    const profileImageUrl = this.fileStorageService.resolvePublicUrl(storedKey);

    this.logger.info("Own user profile image updated", {
      userId: command.userId,
      objectKey: storedKey,
    });

    return {
      profileImageKey: storedKey,
      profileImageUrl,
    };
  }

  async #cleanupObjectSafely(
    bucketKind: StorageBucketKind,
    objectKey: string,
    userId: string,
    reason: string,
  ): Promise<void> {
    try {
      await this.fileStorageService.deleteObject(bucketKind, objectKey);
    } catch (error) {
      this.logger.warn("Best-effort object storage cleanup failed", {
        userId,
        bucketKind,
        objectKey,
        reason,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
}
