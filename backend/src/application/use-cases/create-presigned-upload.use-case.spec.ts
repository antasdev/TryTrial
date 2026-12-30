import {
  FileValidationFailedException,
  UploadAuthorizationException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUploadAuthorizationRepository } from "../../domain/repositories/upload-authorization.repository.interface";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import {
  MANAGER_PROOF_MAX_BYTES,
  PROFILE_IMAGE_MAX_BYTES,
} from "../uploads/upload-policy";
import { CreatePresignedUploadUseCase } from "./create-presigned-upload.use-case";

describe("CreatePresignedUploadUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const clubId = "770e8400-e29b-41d4-a716-446655440002";
  const objectId = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

  let userRepository: jest.Mocked<
    Pick<IUserRepository, "findOwnProfileByUserId">
  >;
  let uploadAuthorizationRepository: jest.Mocked<IUploadAuthorizationRepository>;
  let fileStorageService: jest.Mocked<IFileStorageService>;
  let uploadTokenService: jest.Mocked<IUploadTokenService>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: CreatePresignedUploadUseCase;

  beforeEach(() => {
    userRepository = {
      findOwnProfileByUserId: jest.fn().mockResolvedValue({
        id: "profile-uuid-1",
        userId,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: null,
        bio: null,
        location: null,
        showOnlineStatus: true,
        lastSeenAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    };

    uploadAuthorizationRepository = {
      isUserEligibleForManagerApplication: jest.fn().mockResolvedValue(true),
      canUserUploadClubMedia: jest.fn().mockResolvedValue(true),
    };

    fileStorageService = {
      createPresignedPostUpload: jest.fn().mockResolvedValue({
        uploadMethod: "POST",
        uploadUrl: "https://trytrial-dev-private.s3.us-east-1.amazonaws.com",
        fields: {
          key: `staging/users/${userId}/${objectId}.webp`,
          "Content-Type": "image/webp",
          "x-amz-meta-owner-id": userId,
          "x-amz-meta-purpose": "USER_PROFILE_IMAGE",
          Policy: "signed-policy",
          "X-Amz-Signature": "signed-sig",
        },
        expiresInSeconds: 300,
      }),
      createPresignedGetUrl: jest.fn(),
      headObject: jest.fn(),
      readObjectBytes: jest.fn(),
      putObject: jest.fn(),
      deleteObject: jest.fn(),
      resolvePublicUrl: jest.fn(),
    };

    uploadTokenService = {
      generateObjectId: jest.fn().mockReturnValue(objectId),
      sign: jest.fn().mockReturnValue("signed-upload-token"),
      verify: jest.fn(),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new CreatePresignedUploadUseCase(
      userRepository,
      uploadAuthorizationRepository,
      fileStorageService,
      uploadTokenService,
      logger,
    );
  });

  it("issues a presigned POST policy targeting private staging storage and never exposes final public keys", async () => {
    const result = await useCase.execute({
      userId,
      purpose: "USER_PROFILE_IMAGE",
      contentType: "image/webp",
      fileSize: 204_800,
    });

    const expectedStagingKey = `staging/users/${userId}/${objectId}.webp`;
    expect(fileStorageService.createPresignedPostUpload).toHaveBeenCalledWith({
      bucketKind: "private",
      objectKey: expectedStagingKey,
      contentType: "image/webp",
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: 300,
      metadata: {
        "owner-id": userId,
        purpose: "USER_PROFILE_IMAGE",
      },
    });
    expect(uploadTokenService.sign).toHaveBeenCalledWith({
      userId,
      purpose: "USER_PROFILE_IMAGE",
      objectKey: expectedStagingKey,
      contentType: "image/webp",
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: 300,
    });
    expect(result).toEqual({
      uploadMethod: "POST",
      uploadUrl: "https://trytrial-dev-private.s3.us-east-1.amazonaws.com",
      fields: expect.objectContaining({
        key: expectedStagingKey,
        "Content-Type": "image/webp",
      }) as Record<string, string>,
      objectKey: expectedStagingKey,
      uploadToken: "signed-upload-token",
      expiresInSeconds: 300,
    });
    expect(result.objectKey.startsWith("public/")).toBe(false);

    const loggedContext = logger.info.mock.calls[0]?.[1] as Record<
      string,
      unknown
    >;
    expect(loggedContext).toEqual({
      userId,
      purpose: "USER_PROFILE_IMAGE",
      objectKey: expectedStagingKey,
      expiresInSeconds: 300,
    });
    expect("uploadUrl" in loggedContext).toBe(false);
    expect("uploadToken" in loggedContext).toBe(false);
    expect("fields" in loggedContext).toBe(false);
  });

  it("rejects unsupported MIME types and oversized or non-positive files with FILE_VALIDATION_FAILED", async () => {
    await expect(
      useCase.execute({
        userId,
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/gif",
        fileSize: 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      useCase.execute({
        userId,
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/png",
        fileSize: PROFILE_IMAGE_MAX_BYTES + 1,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      useCase.execute({
        userId,
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 0,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("rejects unsupported purpose and missing profile", async () => {
    await expect(
      useCase.execute({
        userId,
        purpose: "UNKNOWN_PURPOSE" as never,
        contentType: "image/jpeg",
        fileSize: 1024,
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    userRepository.findOwnProfileByUserId.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({
        userId,
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 1024,
      }),
    ).rejects.toBeInstanceOf(UserProfileNotFoundException);
  });

  it("supports MANAGER_PROOF_DOCUMENT uploads up to 10 MB into private staging and checks applicant eligibility", async () => {
    const result = await useCase.execute({
      userId,
      purpose: "MANAGER_PROOF_DOCUMENT",
      contentType: "application/pdf",
      fileSize: MANAGER_PROOF_MAX_BYTES,
    });

    const expectedKey = `staging/manager-proofs/${userId}/${objectId}.pdf`;
    expect(result.objectKey).toBe(expectedKey);
    expect(fileStorageService.createPresignedPostUpload).toHaveBeenCalledWith({
      bucketKind: "private",
      objectKey: expectedKey,
      contentType: "application/pdf",
      maxFileSizeBytes: MANAGER_PROOF_MAX_BYTES,
      expiresInSeconds: 300,
      metadata: {
        "owner-id": userId,
        purpose: "MANAGER_PROOF_DOCUMENT",
      },
    });

    await expect(
      useCase.execute({
        userId,
        purpose: "MANAGER_PROOF_DOCUMENT",
        contentType: "image/webp",
        fileSize: 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      useCase.execute({
        userId,
        purpose: "MANAGER_PROOF_DOCUMENT",
        contentType: "application/pdf",
        fileSize: MANAGER_PROOF_MAX_BYTES + 1,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    uploadAuthorizationRepository.isUserEligibleForManagerApplication.mockResolvedValueOnce(
      false,
    );
    await expect(
      useCase.execute({
        userId,
        purpose: "MANAGER_PROOF_DOCUMENT",
        contentType: "application/pdf",
        fileSize: 1024,
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);
  });

  it("supports CLUB_LOGO and CLUB_COVER_IMAGE uploads only for authorized users and binds clubId", async () => {
    await useCase.execute({
      userId,
      purpose: "CLUB_LOGO",
      contentType: "image/png",
      fileSize: 2048,
      clubId,
    });

    expect(
      uploadAuthorizationRepository.canUserUploadClubMedia,
    ).toHaveBeenCalledWith(userId, clubId);
    expect(fileStorageService.createPresignedPostUpload).toHaveBeenCalledWith({
      bucketKind: "private",
      objectKey: `staging/users/${userId}/club-logos/${objectId}.png`,
      contentType: "image/png",
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: 300,
      metadata: {
        "owner-id": userId,
        purpose: "CLUB_LOGO",
        "club-id": clubId,
      },
    });
    expect(uploadTokenService.sign).toHaveBeenCalledWith({
      userId,
      purpose: "CLUB_LOGO",
      objectKey: `staging/users/${userId}/club-logos/${objectId}.png`,
      contentType: "image/png",
      maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
      expiresInSeconds: 300,
      clubId,
    });

    uploadAuthorizationRepository.canUserUploadClubMedia.mockResolvedValueOnce(
      false,
    );
    await expect(
      useCase.execute({
        userId,
        purpose: "CLUB_COVER_IMAGE",
        contentType: "image/jpeg",
        fileSize: 2048,
        clubId,
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    await expect(
      useCase.execute({
        userId,
        purpose: "CLUB_COVER_IMAGE",
        contentType: "application/pdf",
        fileSize: 2048,
        clubId,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      useCase.execute({
        userId,
        purpose: "CLUB_LOGO",
        contentType: "image/webp",
        fileSize: PROFILE_IMAGE_MAX_BYTES + 1,
        clubId,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });
});
