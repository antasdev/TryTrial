import { INestApplication } from "@nestjs/common";
import sharp from "sharp";
import request from "supertest";
import { App } from "supertest/types";
import type { CreatePresignedUploadResult } from "../../src/application/dto/create-presigned-upload.dto";
import type { UpdateOwnProfileImageResult } from "../../src/application/dto/update-own-profile-image.dto";
import {
  IUploadTokenService,
  UPLOAD_TOKEN_SERVICE,
} from "../../src/application/interfaces/upload-token-service.interface";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { OwnUserProfileResponseDto } from "../../src/presentation/http/dto/own-user-profile-response.dto";
import type { CurrentUserResponseDto } from "../../src/presentation/http/mappers/user-response.mapper";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
} from "../factories/user.factory";
import type { FakeFileStorageService } from "../fakes/fake-file-storage.service";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

describe("PATCH /api/v1/users/me/profile/image (e2e)", () => {
  const userId = DEFAULT_TEST_USER_ID;
  const otherUserId = "660e8400-e29b-41d4-a716-446655440001";
  const publicBaseUrl = "https://trytrial-test-public.s3.us-east-1.amazonaws.com";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let fileStorageService: FakeFileStorageService;
  let uploadTokenService: IUploadTokenService;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    fileStorageService = ctx.fileStorageService;
    uploadTokenService = ctx.moduleFixture.get(UPLOAD_TOKEN_SERVICE);

    userRepository.seed(
      buildStoredUser({
        id: userId,
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-uuid-1",
          userId,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kochi",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt: new Date("2026-12-10T08:00:00.000Z"),
          updatedAt: new Date("2026-12-10T08:00:00.000Z"),
        },
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: otherUserId,
        email: "other@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-uuid-2",
          userId: otherUserId,
          userName: "arjun_kerala",
          displayName: "Arjun Nair",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kozhikode",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt: new Date("2026-12-10T08:00:00.000Z"),
          updatedAt: new Date("2026-12-10T08:00:00.000Z"),
        },
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  async function issuePresignedUpload(
    accessToken: string,
    contentType: "image/jpeg" | "image/png" | "image/webp",
    fileSize: number,
  ): Promise<{ objectKey: string; uploadToken: string }> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType,
        fileSize,
      })
      .expect(200);

    const body = res.body as ApiEnvelope<CreatePresignedUploadResult>;
    return {
      objectKey: body.data.objectKey,
      uploadToken: body.data.uploadToken,
    };
  }

  it("validates staged JPEG, strips EXIF metadata, promotes immutable WebP to public bucket, cleans up staging & previous key, and resolves public URL", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    const jpegWithExif = await sharp({
      create: {
        width: 64,
        height: 48,
        channels: 3,
        background: { r: 20, g: 120, b: 220 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Copyright: "EXIF-PRIVATE-GPS",
          },
        },
      })
      .toBuffer();

    const firstPresign = await issuePresignedUpload(
      token,
      "image/jpeg",
      jpegWithExif.byteLength,
    );
    expect(firstPresign.objectKey.startsWith(`staging/users/${userId}/`)).toBe(
      true,
    );

    fileStorageService.seedObject(
      "private",
      firstPresign.objectKey,
      jpegWithExif,
      {
        contentType: "image/jpeg",
        metadata: {
          "owner-id": userId,
          purpose: "USER_PROFILE_IMAGE",
        },
      },
    );

    const firstUpdateRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(firstPresign)
      .expect(200);

    const firstBody = (
      firstUpdateRes.body as ApiEnvelope<UpdateOwnProfileImageResult>
    ).data;
    expect(firstBody.profileImageKey).toMatch(
      new RegExp(`^public/users/${userId}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(firstBody.profileImageKey).not.toBe(firstPresign.objectKey);
    expect(firstBody.profileImageUrl).toBe(
      `${publicBaseUrl}/${firstBody.profileImageKey}`,
    );

    // Staging object deleted and EXIF stripped from promoted public WebP object
    expect(
      fileStorageService.hasObject("private", firstPresign.objectKey),
    ).toBe(false);
    const promotedObj = fileStorageService.getObject(
      "public",
      firstBody.profileImageKey,
    );
    expect(promotedObj).toBeDefined();
    expect(promotedObj?.contentType).toBe("image/webp");
    expect(promotedObj?.cacheControl).toBe(
      "public, max-age=31536000, immutable",
    );
    const promotedMeta = await sharp(
      Buffer.from(promotedObj!.bytes),
    ).metadata();
    expect(promotedMeta.format).toBe("webp");
    expect(promotedMeta.exif).toBeUndefined();

    // Presigned staging POST replay after confirmation cannot alter final promoted object
    fileStorageService.seedObject(
      "private",
      firstPresign.objectKey,
      Buffer.from("replayed-staging-overwrite"),
      {
        contentType: "image/jpeg",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(firstPresign)
      .expect(403);
    expect(
      fileStorageService.getObject("public", firstBody.profileImageKey)?.bytes,
    ).toEqual(promotedObj?.bytes);

    // GET /users/me/profile and GET /auth/me both return resolved final URL
    const profileRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(
      (profileRes.body as ApiEnvelope<OwnUserProfileResponseDto>).data
        .profileImage,
    ).toBe(`${publicBaseUrl}/${firstBody.profileImageKey}`);

    const meRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(
      (meRes.body as ApiEnvelope<CurrentUserResponseDto>).data.profile
        ?.profileImageUrl,
    ).toBe(`${publicBaseUrl}/${firstBody.profileImageKey}`);

    // Replace with second PNG image -> removes first public key and new staging key
    const secondPng = await sharp({
      create: {
        width: 80,
        height: 80,
        channels: 3,
        background: { r: 200, g: 30, b: 40 },
      },
    })
      .png()
      .toBuffer();

    const secondPresign = await issuePresignedUpload(
      token,
      "image/png",
      secondPng.byteLength,
    );
    fileStorageService.seedObject(
      "private",
      secondPresign.objectKey,
      secondPng,
      {
        contentType: "image/png",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );

    const secondUpdateRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(secondPresign)
      .expect(200);

    const secondBody = (
      secondUpdateRes.body as ApiEnvelope<UpdateOwnProfileImageResult>
    ).data;
    expect(userRepository.getById(userId)?.profile?.profileImage).toBe(
      secondBody.profileImageKey,
    );
    expect(
      fileStorageService.hasObject("private", secondPresign.objectKey),
    ).toBe(false);
    expect(
      fileStorageService.hasObject("public", firstBody.profileImageKey),
    ).toBe(false);
    expect(
      fileStorageService.hasObject("public", secondBody.profileImageKey),
    ).toBe(true);
  });

  it("enforces atomic single-use uploadToken consumption under concurrent confirmation requests", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    const pngBytes = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 40, g: 140, b: 200 },
      },
    })
      .png()
      .toBuffer();

    const presign = await issuePresignedUpload(
      token,
      "image/png",
      pngBytes.byteLength,
    );
    fileStorageService.seedObject("private", presign.objectKey, pngBytes, {
      contentType: "image/png",
      metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
    });

    const responses = await Promise.all([
      request(app.getHttpServer())
        .patch("/api/v1/users/me/profile/image")
        .set("Authorization", `Bearer ${token}`)
        .send(presign),
      request(app.getHttpServer())
        .patch("/api/v1/users/me/profile/image")
        .set("Authorization", `Bearer ${token}`)
        .send(presign),
      request(app.getHttpServer())
        .patch("/api/v1/users/me/profile/image")
        .set("Authorization", `Bearer ${token}`)
        .send(presign),
    ]);

    const okResponses = responses.filter((res) => res.status === 200);
    const rejectedResponses = responses.filter((res) => res.status === 403);
    expect(okResponses).toHaveLength(1);
    expect(rejectedResponses).toHaveLength(2);
  });

  it("rejects direct public keys, expired/cross-user tokens, corrupt/animated/MIME-mismatched/oversized files", async () => {
    const tokenUser1 = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });
    const tokenUser2 = await signTestAccessToken({
      sub: otherUserId,
      email: "other@example.com",
      role: UserRole.USER,
    });

    const user2Presign = await issuePresignedUpload(
      tokenUser2,
      "image/png",
      2048,
    );

    // Cross-user token & key -> 403 FORBIDDEN
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(user2Presign)
      .expect(403);

    // Attempting to submit a public key directly -> 403 FORBIDDEN
    const forgedPublicKey = `public/users/${userId}/00000000-0000-4000-8000-000000000001.webp`;
    const publicTargetToken = uploadTokenService.sign({
      userId,
      purpose: "USER_PROFILE_IMAGE",
      objectKey: forgedPublicKey,
      contentType: "image/webp",
      maxFileSizeBytes: 5 * 1024 * 1024,
      expiresInSeconds: 300,
    });
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send({ objectKey: forgedPublicKey, uploadToken: publicTargetToken })
      .expect(403);

    // Expired token -> 403 FORBIDDEN
    const expiredKey = `staging/users/${userId}/00000000-0000-4000-8000-000000000002.webp`;
    const expiredToken = uploadTokenService.sign({
      userId,
      purpose: "USER_PROFILE_IMAGE",
      objectKey: expiredKey,
      contentType: "image/webp",
      maxFileSizeBytes: 5 * 1024 * 1024,
      expiresInSeconds: -10,
    });
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send({ objectKey: expiredKey, uploadToken: expiredToken })
      .expect(403);

    // Missing staging object -> 400 FILE_VALIDATION_FAILED
    const missingPresign = await issuePresignedUpload(
      tokenUser1,
      "image/jpeg",
      2048,
    );
    const missingRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(missingPresign)
      .expect(400);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );

    // Corrupt text disguised as JPEG -> 400 FILE_VALIDATION_FAILED & cleans up staging
    const corruptPresign = await issuePresignedUpload(
      tokenUser1,
      "image/jpeg",
      2048,
    );
    fileStorageService.seedObject(
      "private",
      corruptPresign.objectKey,
      Buffer.from("not actually a jpeg image"),
      {
        contentType: "image/jpeg",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );
    const corruptRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(corruptPresign)
      .expect(400);
    expect((corruptRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );
    expect(
      fileStorageService.hasObject("private", corruptPresign.objectKey),
    ).toBe(false);

    // Real PNG uploaded for JPEG presign -> MIME mismatch -> 400 FILE_VALIDATION_FAILED
    const mismatchPresign = await issuePresignedUpload(
      tokenUser1,
      "image/jpeg",
      2048,
    );
    const pngBytes = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 10, g: 10, b: 10 },
      },
    })
      .png()
      .toBuffer();

    fileStorageService.seedObject(
      "private",
      mismatchPresign.objectKey,
      pngBytes,
      {
        contentType: "image/jpeg",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );
    const mismatchRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(mismatchPresign)
      .expect(400);
    expect((mismatchRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );

    // Oversized pixel dimensions (>4096px wide) -> 400 FILE_VALIDATION_FAILED
    const widePng = await sharp({
      create: {
        width: 4097,
        height: 2,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
    })
      .png()
      .toBuffer();
    const widePresign = await issuePresignedUpload(
      tokenUser1,
      "image/png",
      widePng.byteLength,
    );
    fileStorageService.seedObject("private", widePresign.objectKey, widePng, {
      contentType: "image/png",
      metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
    });
    const wideRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(widePresign)
      .expect(400);
    expect((wideRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );
    expect(
      fileStorageService.hasObject("private", widePresign.objectKey),
    ).toBe(false);

    // Animated/multi-page WebP -> 400 FILE_VALIDATION_FAILED
    const frame1 = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const frame2 = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 0, g: 255, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const animatedWebp = await sharp([frame1, frame2], {
      join: { animated: true },
    })
      .webp()
      .toBuffer();
    const animPresign = await issuePresignedUpload(
      tokenUser1,
      "image/webp",
      animatedWebp.byteLength,
    );
    fileStorageService.seedObject(
      "private",
      animPresign.objectKey,
      animatedWebp,
      {
        contentType: "image/webp",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );
    const animRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send(animPresign)
      .expect(400);
    expect((animRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );

    // PATCH /users/me/profile continues rejecting profileImage field
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${tokenUser1}`)
      .send({ profileImage: "public/users/attacker/file.webp" })
      .expect(400);
  });

  it("rolls back promoted final public object & cleans staging on DB failure, and ignores cleanup errors on success", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    const pngBytes = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 50, g: 150, b: 50 },
      },
    })
      .png()
      .toBuffer();

    const presign = await issuePresignedUpload(
      token,
      "image/png",
      pngBytes.byteLength,
    );
    fileStorageService.seedObject("private", presign.objectKey, pngBytes, {
      contentType: "image/png",
      metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
    });

    userRepository.updateOwnProfileImageByUserId.mockRejectedValueOnce(
      new Error("PostgreSQL failure"),
    );

    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(presign)
      .expect(500);

    expect(fileStorageService.objects.size).toBe(0);
    expect(userRepository.getById(userId)?.profile?.profileImage).toBeNull();

    // Seed an existing managed key, upload new image, fail cleanup deletes -> HTTP 200 succeeds
    const oldKey = `public/users/${userId}/00000000-0000-4000-8000-000000000001.webp`;
    await userRepository.updateOwnProfileImageByUserId(userId, oldKey);
    fileStorageService.seedObject("public", oldKey, pngBytes, {
      contentType: "image/webp",
      metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
    });

    const presign2 = await issuePresignedUpload(
      token,
      "image/png",
      pngBytes.byteLength,
    );
    fileStorageService.seedObject("private", presign2.objectKey, pngBytes, {
      contentType: "image/png",
      metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
    });
    fileStorageService.deleteObject.mockRejectedValueOnce(
      new Error("S3 temporary delete failure"),
    );

    const okRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(presign2)
      .expect(200);

    const okBody = (okRes.body as ApiEnvelope<UpdateOwnProfileImageResult>).data;
    expect(okBody.profileImageKey).toMatch(
      new RegExp(`^public/users/${userId}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(userRepository.getById(userId)?.profile?.profileImage).toBe(
      okBody.profileImageKey,
    );

    // Oversized staged binary (>5 MB) fails validation and preserves existing profileImage
    const oversizedPresign = await issuePresignedUpload(
      token,
      "image/png",
      2048,
    );
    fileStorageService.seedObject(
      "private",
      oversizedPresign.objectKey,
      Buffer.alloc(5 * 1024 * 1024 + 1, 1),
      {
        contentType: "image/png",
        metadata: { "owner-id": userId, purpose: "USER_PROFILE_IMAGE" },
      },
    );
    const oversizedRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${token}`)
      .send(oversizedPresign)
      .expect(400);
    expect((oversizedRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );
    expect(userRepository.getById(userId)?.profile?.profileImage).toBe(
      okBody.profileImageKey,
    );
  });

  it("requires valid active JWT authentication on PATCH /users/me/profile/image", async () => {
    const res = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .send({
        objectKey: `staging/users/${userId}/00000000-0000-4000-8000-000000000099.webp`,
        uploadToken: "any-token",
      })
      .expect(401);

    expect((res.body as ErrorResponseBody).success).toBe(false);
    expect((res.body as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
  });
});
