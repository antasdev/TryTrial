import {
  FileValidationFailedException,
  UploadAuthorizationException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  CreatePresignedUploadCommand,
  CreatePresignedUploadResult,
} from "../dto/create-presigned-upload.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import {
  buildStagingProfileImageObjectKey,
  isSupportedProfileImageMimeType,
  PRESIGN_EXPIRES_IN_SECONDS,
  PROFILE_IMAGE_MAX_BYTES,
} from "../uploads/upload-policy";

export class CreatePresignedUploadUseCase {
  constructor(
    private readonly userRepository: Pick<
      IUserRepository,
      "findOwnProfileByUserId"
    >,
    private readonly fileStorageService: IFileStorageService,
    private readonly uploadTokenService: IUploadTokenService,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: CreatePresignedUploadCommand,
  ): Promise<CreatePresignedUploadResult> {
    if (command.purpose !== "USER_PROFILE_IMAGE") {
      throw new UploadAuthorizationException(
        "Requested upload purpose is not permitted.",
      );
    }

    if (!isSupportedProfileImageMimeType(command.contentType)) {
      throw new FileValidationFailedException(
        "Unsupported image content type. Allowed types: image/jpeg, image/png, image/webp.",
      );
    }

    if (
      !Number.isInteger(command.fileSize) ||
      command.fileSize < 1 ||
      command.fileSize > PROFILE_IMAGE_MAX_BYTES
    ) {
      throw new FileValidationFailedException(
        "File size must be between 1 byte and 5 MB.",
      );
    }

    const existingProfile = await this.userRepository.findOwnProfileByUserId(
      command.userId,
    );
    if (!existingProfile) {
      throw new UserProfileNotFoundException();
    }

    const stagingObjectId = this.uploadTokenService.generateObjectId();
    const stagingKey = buildStagingProfileImageObjectKey(
      command.userId,
      stagingObjectId,
      command.contentType,
    );

    const presigned = await this.fileStorageService.createPresignedPostUpload({
      bucketKind: "private",
      objectKey: stagingKey,
      contentType: command.contentType,
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: PRESIGN_EXPIRES_IN_SECONDS,
      metadata: {
        "owner-id": command.userId,
        purpose: command.purpose,
      },
    });

    const uploadToken = this.uploadTokenService.sign({
      userId: command.userId,
      purpose: command.purpose,
      objectKey: stagingKey,
      contentType: command.contentType,
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: PRESIGN_EXPIRES_IN_SECONDS,
    });

    this.logger.info("Presigned staging upload policy issued", {
      userId: command.userId,
      purpose: command.purpose,
      objectKey: stagingKey,
      expiresInSeconds: presigned.expiresInSeconds,
    });

    return {
      uploadMethod: presigned.uploadMethod,
      uploadUrl: presigned.uploadUrl,
      fields: presigned.fields,
      objectKey: stagingKey,
      uploadToken,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }
}
