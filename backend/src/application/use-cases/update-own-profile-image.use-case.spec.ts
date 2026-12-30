import {
  FileValidationFailedException,
  UploadAuthorizationException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { IImageValidator } from "../interfaces/image-validator.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import {
  PROFILE_IMAGE_CACHE_CONTROL,
  PROFILE_IMAGE_MAX_BYTES,
} from "../uploads/upload-policy";
import { UpdateOwnProfileImageUseCase } from "./update-own-profile-image.use-case";

describe("UpdateOwnProfileImageUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const otherUserId = "660e8400-e29b-41d4-a716-446655440001";
  const stagingKey = `staging/users/${userId}/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d.jpg`;
  const finalObjectId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const finalKey = `public/users/${userId}/${finalObjectId}.webp`;
  const previousManagedKey = `public/users/${userId}/11111111-2222-4333-8444-555555555555.webp`;

  let userRepository: jest.Mocked<
    Pick<IUserRepository, "updateOwnProfileImageByUserId">
  >;
  let fileStorageService: jest.Mocked<IFileStorageService>;
  let imageValidator: jest.Mocked<IImageValidator>;
  let uploadTokenService: jest.Mocked<IUploadTokenService>;
  let uploadTokenStore: jest.Mocked<IUploadTokenStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: UpdateOwnProfileImageUseCase;

  beforeEach(() => {
    const updatedProfile = {
      id: "profile-uuid-1",
      userId,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: finalKey,
      bio: null,
      location: null,
      showOnlineStatus: true,
      lastSeenAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    userRepository = {
      updateOwnProfileImageByUserId: jest.fn().mockResolvedValue({
        profile: updatedProfile,
        previousProfileImage: null,
      }),
    };

    fileStorageService = {
      createPresignedPostUpload: jest.fn(),
      createPresignedGetUrl: jest.fn(),
      headObject: jest.fn().mockResolvedValue({
        contentLength: 1024,
        contentType: "image/jpeg",
        metadata: {
          "owner-id": userId,
          purpose: "USER_PROFILE_IMAGE",
        },
      }),
      readObjectBytes: jest.fn().mockResolvedValue(Uint8Array.from([1, 2, 3])),
      putObject: jest.fn().mockResolvedValue(undefined),
      deleteObject: jest.fn().mockResolvedValue(undefined),
      resolvePublicUrl: jest
        .fn()
        .mockImplementation((key: string) => `https://cdn.trytrial.dev/${key}`),
    };

    imageValidator = {
      validateAndSanitizeProfileImage: jest.fn().mockResolvedValue({
        sourceMimeType: "image/jpeg",
        outputMimeType: "image/webp",
        width: 256,
        height: 256,
        bytes: Uint8Array.from([8, 9, 10]),
      }),
    };

    uploadTokenService = {
      generateObjectId: jest.fn().mockReturnValue(finalObjectId),
      sign: jest.fn(),
      verify: jest.fn().mockReturnValue({
        jti: "jti-uuid-1",
        userId,
        purpose: "USER_PROFILE_IMAGE",
        objectKey: stagingKey,
        contentType: "image/jpeg",
        maxFileSizeBytes: PROFILE_IMAGE_MAX_BYTES,
        expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
      }),
    };

    uploadTokenStore = {
      consumeOnce: jest.fn().mockResolvedValue(true),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new UpdateOwnProfileImageUseCase(
      userRepository,
      fileStorageService,
      imageValidator,
      uploadTokenService,
      uploadTokenStore,
      logger,
    );
  });

  it("consumes jti once, sanitizes staging image, promotes WebP to public bucket, persists DB first, then cleans up staging & previous public key", async () => {
    userRepository.updateOwnProfileImageByUserId.mockResolvedValueOnce({
      profile: {
        id: "profile-uuid-1",
        userId,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: finalKey,
        bio: null,
        location: null,
        showOnlineStatus: true,
        lastSeenAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      previousProfileImage: previousManagedKey,
    });

    const result = await useCase.execute({
      userId,
      objectKey: stagingKey,
      uploadToken: "valid-token",
    });

    expect(result).toEqual({
      profileImageKey: finalKey,
      profileImageUrl: `https://cdn.trytrial.dev/${finalKey}`,
    });

    expect(uploadTokenStore.consumeOnce).toHaveBeenCalledWith({
      jti: "jti-uuid-1",
      userId,
      expiresInSeconds: expect.any(Number) as number,
    });
    expect(fileStorageService.headObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );
    expect(fileStorageService.putObject).toHaveBeenCalledWith({
      bucketKind: "public",
      objectKey: finalKey,
      body: Uint8Array.from([8, 9, 10]),
      contentType: "image/webp",
      cacheControl: PROFILE_IMAGE_CACHE_CONTROL,
      metadata: {
        "owner-id": userId,
        purpose: "USER_PROFILE_IMAGE",
      },
    });

    const persistOrder =
      userRepository.updateOwnProfileImageByUserId.mock.invocationCallOrder[0];
    const deleteOrder =
      fileStorageService.deleteObject.mock.invocationCallOrder[0];
    expect(persistOrder).toBeLessThan(deleteOrder);

    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "public",
      previousManagedKey,
    );
  });

  it("rejects already-consumed tokens immediately without inspecting S3 or PostgreSQL", async () => {
    uploadTokenStore.consumeOnce.mockResolvedValueOnce(false);

    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "replayed-token",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    expect(fileStorageService.headObject).not.toHaveBeenCalled();
    expect(userRepository.updateOwnProfileImageByUserId).not.toHaveBeenCalled();
  });

  it("preserves external legacy URLs and ignores cleanup errors after DB commit", async () => {
    userRepository.updateOwnProfileImageByUserId.mockResolvedValueOnce({
      profile: {
        id: "profile-uuid-1",
        userId,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: finalKey,
        bio: null,
        location: null,
        showOnlineStatus: true,
        lastSeenAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      previousProfileImage: "https://cdn.example.com/legacy/avatar.webp",
    });

    await useCase.execute({
      userId,
      objectKey: stagingKey,
      uploadToken: "valid-token",
    });
    expect(fileStorageService.deleteObject).toHaveBeenCalledTimes(1);
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );

    userRepository.updateOwnProfileImageByUserId.mockResolvedValueOnce({
      profile: {
        id: "profile-uuid-1",
        userId,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: finalKey,
        bio: null,
        location: null,
        showOnlineStatus: true,
        lastSeenAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      previousProfileImage: previousManagedKey,
    });
    fileStorageService.deleteObject.mockRejectedValue(new Error("S3 glitch"));

    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).resolves.toEqual({
      profileImageKey: finalKey,
      profileImageUrl: `https://cdn.trytrial.dev/${finalKey}`,
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("rejects direct public keys, cross-user keys, invalid tokens, and metadata mismatches", async () => {
    await expect(
      useCase.execute({
        userId,
        objectKey: `public/users/${userId}/direct.webp`,
        uploadToken: "valid-token",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    await expect(
      useCase.execute({
        userId,
        objectKey: `staging/users/${otherUserId}/file.webp`,
        uploadToken: "valid-token",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    uploadTokenService.verify.mockReturnValueOnce(null);
    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "bad-token",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);

    fileStorageService.headObject.mockResolvedValueOnce({
      contentLength: 1024,
      metadata: {
        "owner-id": otherUserId,
        purpose: "USER_PROFILE_IMAGE",
      },
    });
    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);
  });

  it("enforces token maxFileSizeBytes and rolls back final public + staging objects on DB failure", async () => {
    uploadTokenService.verify.mockReturnValueOnce({
      jti: "jti-small",
      userId,
      purpose: "USER_PROFILE_IMAGE",
      objectKey: stagingKey,
      contentType: "image/jpeg",
      maxFileSizeBytes: 512,
      expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
    });

    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );

    fileStorageService.deleteObject.mockClear();
    userRepository.updateOwnProfileImageByUserId.mockRejectedValueOnce(
      new Error("DB deadlock"),
    );

    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).rejects.toThrow("DB deadlock");
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "public",
      finalKey,
    );
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );

    fileStorageService.deleteObject.mockClear();
    userRepository.updateOwnProfileImageByUserId.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).rejects.toBeInstanceOf(UserProfileNotFoundException);
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "public",
      finalKey,
    );
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );

    fileStorageService.deleteObject.mockClear();
    userRepository.updateOwnProfileImageByUserId.mockClear();
    fileStorageService.putObject.mockRejectedValueOnce(new Error("S3 outage"));
    await expect(
      useCase.execute({
        userId,
        objectKey: stagingKey,
        uploadToken: "valid-token",
      }),
    ).rejects.toThrow("S3 outage");
    expect(userRepository.updateOwnProfileImageByUserId).not.toHaveBeenCalled();
    expect(fileStorageService.deleteObject).toHaveBeenCalledWith(
      "private",
      stagingKey,
    );
  });
});
