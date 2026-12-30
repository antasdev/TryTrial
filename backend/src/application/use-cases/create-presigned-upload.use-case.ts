import {
  FileValidationFailedException,
  UploadAuthorizationException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUploadAuthorizationRepository } from "../../domain/repositories/upload-authorization.repository.interface";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  CreatePresignedUploadCommand,
  CreatePresignedUploadResult,
} from "../dto/create-presigned-upload.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import {
  buildStagingObjectKey,
  type ImageUploadMimeType,
  isClubMediaPurpose,
  type ManagerProofMimeType,
  PRESIGN_EXPIRES_IN_SECONDS,
  UPLOAD_PURPOSE_POLICIES,
  UPLOAD_PURPOSES,
} from "../uploads/upload-policy";

export class CreatePresignedUploadUseCase {
  constructor(
    private readonly userRepository: Pick<
      IUserRepository,
      "findOwnProfileByUserId"
    >,
    private readonly uploadAuthorizationRepository: IUploadAuthorizationRepository,
    private readonly fileStorageService: IFileStorageService,
    private readonly uploadTokenService: IUploadTokenService,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: CreatePresignedUploadCommand,
  ): Promise<CreatePresignedUploadResult> {
    if (!(UPLOAD_PURPOSES as readonly string[]).includes(command.purpose)) {
      throw new UploadAuthorizationException(
        "Requested upload purpose is not permitted.",
      );
    }

    const policy = UPLOAD_PURPOSE_POLICIES[command.purpose];

    if (!policy.allowedMimeTypes.includes(command.contentType)) {
      throw new FileValidationFailedException(
        `Unsupported content type for ${command.purpose}. Allowed types: ${policy.allowedMimeTypes.join(", ")}.`,
      );
    }

    if (
      !Number.isInteger(command.fileSize) ||
      command.fileSize < 1 ||
      command.fileSize > policy.maxFileSizeBytes
    ) {
      throw new FileValidationFailedException(
        `File size must be between 1 byte and ${policy.maxSizeLabel}.`,
      );
    }

    if (command.clubId !== undefined && !isClubMediaPurpose(command.purpose)) {
      throw new UploadAuthorizationException(
        "clubId is only permitted for club media uploads.",
      );
    }

    await this.#assertAuthorized(command);

    const stagingObjectId = this.uploadTokenService.generateObjectId();
    const stagingKey = buildStagingObjectKey(
      command.userId,
      command.purpose,
      stagingObjectId,
      command.contentType as ImageUploadMimeType | ManagerProofMimeType,
    );

    const metadata: Record<string, string> = {
      "owner-id": command.userId,
      purpose: command.purpose,
      ...(command.clubId !== undefined ? { "club-id": command.clubId } : {}),
    };

    const presigned = await this.fileStorageService.createPresignedPostUpload({
      bucketKind: "private",
      objectKey: stagingKey,
      contentType: command.contentType,
      maxFileSizeBytes: policy.maxFileSizeBytes,
      expiresInSeconds: PRESIGN_EXPIRES_IN_SECONDS,
      metadata,
    });

    const uploadToken = this.uploadTokenService.sign({
      userId: command.userId,
      purpose: command.purpose,
      objectKey: stagingKey,
      contentType: command.contentType,
      maxFileSizeBytes: policy.maxFileSizeBytes,
      expiresInSeconds: PRESIGN_EXPIRES_IN_SECONDS,
      ...(command.clubId !== undefined ? { clubId: command.clubId } : {}),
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

  async #assertAuthorized(command: CreatePresignedUploadCommand): Promise<void> {
    if (command.purpose === "USER_PROFILE_IMAGE") {
      const existingProfile = await this.userRepository.findOwnProfileByUserId(
        command.userId,
      );
      if (!existingProfile) {
        throw new UserProfileNotFoundException();
      }
      return;
    }

    if (command.purpose === "MANAGER_PROOF_DOCUMENT") {
      const eligible =
        await this.uploadAuthorizationRepository.isUserEligibleForManagerApplication(
          command.userId,
        );
      if (!eligible) {
        throw new UploadAuthorizationException(
          "User is not authorized to upload a manager application proof document.",
        );
      }
      return;
    }

    const authorized =
      await this.uploadAuthorizationRepository.canUserUploadClubMedia(
        command.userId,
        command.clubId,
      );
    if (!authorized) {
      throw new UploadAuthorizationException(
        "User is not authorized to upload club media.",
      );
    }
  }
}
