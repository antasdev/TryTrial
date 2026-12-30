import {
  FileValidationFailedException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  UpdateOwnProfileImageCommand,
  UpdateOwnProfileImageResult,
} from "../dto/update-own-profile-image.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { IImageValidator } from "../interfaces/image-validator.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import {
  cleanupObjectSafely,
  consumeAndReadValidatedStagingObject,
} from "../uploads/staged-media.helper";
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
    const { stagingKey, claims, effectiveMaxBytes, bytes } =
      await consumeAndReadValidatedStagingObject(
        {
          userId: command.userId,
          purpose: "USER_PROFILE_IMAGE",
          objectKey: command.objectKey,
          uploadToken: command.uploadToken,
          policyMaxBytes: PROFILE_IMAGE_MAX_BYTES,
          isValidStagingKey: isUserOwnedStagingProfileImageKey,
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
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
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
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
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
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "public",
        finalKey,
        command.userId,
        "rollback-after-db-error",
      );
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        command.userId,
        "cleanup-staging-after-db-error",
      );
      throw error;
    }

    if (!persisted) {
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "public",
        finalKey,
        command.userId,
        "rollback-missing-profile",
      );
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
        "private",
        stagingKey,
        command.userId,
        "cleanup-staging-missing-profile",
      );
      throw new UserProfileNotFoundException();
    }

    await cleanupObjectSafely(
      this.fileStorageService,
      this.logger,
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
      await cleanupObjectSafely(
        this.fileStorageService,
        this.logger,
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
}
