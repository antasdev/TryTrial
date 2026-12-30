import sharp from "sharp";
import {
  FileValidationFailedException,
  StorageServiceUnavailableException,
  UploadAuthorizationException,
} from "../../domain/exceptions/domain.exception";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IDocumentValidator } from "../interfaces/document-validator.interface";
import type { IImageValidator } from "../interfaces/image-validator.interface";
import type { IUploadTokenService } from "../interfaces/upload-token-service.interface";
import type { IUploadTokenStore } from "../interfaces/upload-token-store.interface";
import { FileDocumentValidator } from "../../infrastructure/storage/file-document.validator";
import { SharpImageValidator } from "../../infrastructure/storage/sharp-image.validator";
import { InMemoryUploadTokenStore } from "../../../test/fakes/in-memory-upload-token.store";
import { FakeFileStorageService } from "../../../test/fakes/fake-file-storage.service";
import { ClubMediaStorageService } from "./club-media-storage.service";
import {
  IMAGE_UPLOAD_MAX_BYTES,
  MANAGER_PROOF_MAX_BYTES,
  PRIVATE_PROOF_CACHE_CONTROL,
  PUBLIC_IMMUTABLE_CACHE_CONTROL,
} from "./upload-policy";

describe("ClubMediaStorageService", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const clubId = "770e8400-e29b-41d4-a716-446655440002";
  const stagingObjectId = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
  const finalObjectId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  let fileStorageService: FakeFileStorageService;
  let imageValidator: IImageValidator;
  let documentValidator: IDocumentValidator;
  let uploadTokenService: jest.Mocked<IUploadTokenService>;
  let uploadTokenStore: IUploadTokenStore;
  let logger: jest.Mocked<IAppLogger>;
  let service: ClubMediaStorageService;

  beforeEach(() => {
    fileStorageService = new FakeFileStorageService();
    imageValidator = new SharpImageValidator();
    documentValidator = new FileDocumentValidator(imageValidator);
    uploadTokenStore = new InMemoryUploadTokenStore();

    uploadTokenService = {
      generateObjectId: jest.fn().mockReturnValue(finalObjectId),
      sign: jest.fn(),
      verify: jest.fn(),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    service = new ClubMediaStorageService(
      fileStorageService,
      imageValidator,
      documentValidator,
      uploadTokenService,
      uploadTokenStore,
      logger,
    );
  });

  it("validates, strips EXIF, converts to WebP, promotes CLUB_LOGO and CLUB_COVER_IMAGE, and cleans up replaced media", async () => {
    const logoStagingKey = `staging/users/${userId}/club-logos/${stagingObjectId}.jpg`;
    const coverStagingKey = `staging/users/${userId}/club-covers/${stagingObjectId}.png`;

    const jpegWithExif = await sharp({
      create: {
        width: 80,
        height: 80,
        channels: 3,
        background: { r: 10, g: 90, b: 180 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            ImageDescription: "GPS Club Upload Secret",
          },
        },
      })
      .toBuffer();

    const pngCover = await sharp({
      create: {
        width: 120,
        height: 60,
        channels: 4,
        background: { r: 30, g: 160, b: 70, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    fileStorageService.seedObject("private", logoStagingKey, jpegWithExif, {
      contentType: "image/jpeg",
      metadata: {
        "owner-id": userId,
        purpose: "CLUB_LOGO",
        "club-id": clubId,
      },
    });
    fileStorageService.seedObject("private", coverStagingKey, pngCover, {
      contentType: "image/png",
      metadata: {
        "owner-id": userId,
        purpose: "CLUB_COVER_IMAGE",
      },
    });

    uploadTokenService.verify
      .mockReturnValueOnce({
        jti: "jti-logo-1",
        userId,
        purpose: "CLUB_LOGO",
        objectKey: logoStagingKey,
        contentType: "image/jpeg",
        maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
        expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
        clubId,
      })
      .mockReturnValueOnce({
        jti: "jti-cover-1",
        userId,
        purpose: "CLUB_COVER_IMAGE",
        objectKey: coverStagingKey,
        contentType: "image/png",
        maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
        expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
      });

    const promotedLogo = await service.promoteClubMedia({
      userId,
      purpose: "CLUB_LOGO",
      objectKey: logoStagingKey,
      uploadToken: "token-logo",
      clubId,
    });

    expect(promotedLogo.objectKey).toBe(
      `public/clubs/logos/${finalObjectId}.webp`,
    );
    expect(promotedLogo.publicUrl).toBe(
      `https://trytrial-test-public.s3.us-east-1.amazonaws.com/public/clubs/logos/${finalObjectId}.webp`,
    );

    const storedLogo = fileStorageService.getObject(
      "public",
      promotedLogo.objectKey,
    );
    expect(storedLogo?.contentType).toBe("image/webp");
    expect(storedLogo?.cacheControl).toBe(PUBLIC_IMMUTABLE_CACHE_CONTROL);
    expect(
      Buffer.from(storedLogo?.bytes ?? []).toString("latin1"),
    ).not.toContain("GPS Club Upload Secret");

    await promotedLogo.cleanupStaging();
    expect(fileStorageService.hasObject("private", logoStagingKey)).toBe(false);

    const oldLogoKey =
      "public/clubs/logos/11111111-2222-4333-8444-555555555555.webp";
    fileStorageService.seedObject("public", oldLogoKey, Uint8Array.from([1]));
    await service.cleanupReplacedClubMedia(
      "CLUB_LOGO",
      oldLogoKey,
      userId,
      promotedLogo.objectKey,
    );
    expect(fileStorageService.hasObject("public", oldLogoKey)).toBe(false);

    const promotedCover = await service.promoteClubMedia({
      userId,
      purpose: "CLUB_COVER_IMAGE",
      objectKey: coverStagingKey,
      uploadToken: "token-cover",
    });
    expect(promotedCover.objectKey).toBe(
      `public/clubs/covers/${finalObjectId}.webp`,
    );
    expect(fileStorageService.hasObject("public", promotedCover.objectKey)).toBe(
      true,
    );
  });

  it("promotes PDF MANAGER_PROOF_DOCUMENT strictly to private storage without passing PDF to Sharp and generates <=300s presigned GET URLs", async () => {
    const proofStagingKey = `staging/manager-proofs/${userId}/${stagingObjectId}.pdf`;
    const validPdf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
      "latin1",
    );

    fileStorageService.seedObject("private", proofStagingKey, validPdf, {
      contentType: "application/pdf",
      metadata: {
        "owner-id": userId,
        purpose: "MANAGER_PROOF_DOCUMENT",
      },
    });

    const imageSpy = jest.spyOn(
      imageValidator,
      "validateAndSanitizeProfileImage",
    );

    uploadTokenService.verify.mockReturnValue({
      jti: "jti-proof-pdf-1",
      userId,
      purpose: "MANAGER_PROOF_DOCUMENT",
      objectKey: proofStagingKey,
      contentType: "application/pdf",
      maxFileSizeBytes: MANAGER_PROOF_MAX_BYTES,
      expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
    });

    const promoted = await service.promoteManagerProofDocument({
      userId,
      objectKey: proofStagingKey,
      uploadToken: "token-proof",
    });

    expect(imageSpy).not.toHaveBeenCalled();
    expect(promoted.mimeType).toBe("application/pdf");
    expect(promoted.objectKey).toBe(
      `private/manager-proofs/${userId}/${finalObjectId}.pdf`,
    );
    expect(fileStorageService.hasObject("public", promoted.objectKey)).toBe(
      false,
    );

    const storedPrivateProof = fileStorageService.getObject(
      "private",
      promoted.objectKey,
    );
    expect(storedPrivateProof?.contentType).toBe("application/pdf");
    expect(storedPrivateProof?.cacheControl).toBe(PRIVATE_PROOF_CACHE_CONTROL);

    await promoted.cleanupStaging();
    expect(fileStorageService.hasObject("private", proofStagingKey)).toBe(
      false,
    );

    const download = await service.createPresignedProofDownloadUrl(
      promoted.objectKey,
      180,
    );
    expect(download.expiresInSeconds).toBe(180);
    expect(download.downloadUrl).toContain(promoted.objectKey);

    await expect(
      service.createPresignedProofDownloadUrl(promoted.objectKey, 301),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      service.createPresignedProofDownloadUrl("public/clubs/logos/x.webp", 120),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Replay of consumed proof upload token fails closed
    await expect(
      service.promoteManagerProofDocument({
        userId,
        objectKey: proofStagingKey,
        uploadToken: "token-proof",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);
  });

  it("rejects corrupt PDF in staging, cleans up staging, and cleans up staging on S3 putObject failure", async () => {
    const corruptProofKey = `staging/manager-proofs/${userId}/${stagingObjectId}.pdf`;
    fileStorageService.seedObject(
      "private",
      corruptProofKey,
      Buffer.from("not-a-valid-pdf-payload", "utf8"),
      {
        contentType: "application/pdf",
        metadata: {
          "owner-id": userId,
          purpose: "MANAGER_PROOF_DOCUMENT",
        },
      },
    );

    uploadTokenService.verify.mockReturnValueOnce({
      jti: "jti-corrupt-1",
      userId,
      purpose: "MANAGER_PROOF_DOCUMENT",
      objectKey: corruptProofKey,
      contentType: "application/pdf",
      maxFileSizeBytes: MANAGER_PROOF_MAX_BYTES,
      expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
    });

    await expect(
      service.promoteManagerProofDocument({
        userId,
        objectKey: corruptProofKey,
        uploadToken: "token-corrupt",
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
    expect(fileStorageService.hasObject("private", corruptProofKey)).toBe(
      false,
    );

    const validLogoKey = `staging/users/${userId}/club-logos/${stagingObjectId}.png`;
    const png = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 1, g: 2, b: 3, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    fileStorageService.seedObject("private", validLogoKey, png, {
      contentType: "image/png",
      metadata: {
        "owner-id": userId,
        purpose: "CLUB_LOGO",
      },
    });
    fileStorageService.putObject.mockRejectedValueOnce(
      new StorageServiceUnavailableException(),
    );

    uploadTokenService.verify.mockReturnValueOnce({
      jti: "jti-s3-fail-1",
      userId,
      purpose: "CLUB_LOGO",
      objectKey: validLogoKey,
      contentType: "image/png",
      maxFileSizeBytes: IMAGE_UPLOAD_MAX_BYTES,
      expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 300,
    });

    await expect(
      service.promoteClubMedia({
        userId,
        purpose: "CLUB_LOGO",
        objectKey: validLogoKey,
        uploadToken: "token-s3-fail",
      }),
    ).rejects.toBeInstanceOf(StorageServiceUnavailableException);
    expect(fileStorageService.hasObject("private", validLogoKey)).toBe(false);
    expect(
      fileStorageService.hasObject(
        "public",
        `public/clubs/logos/${finalObjectId}.webp`,
      ),
    ).toBe(false);
  });
});
