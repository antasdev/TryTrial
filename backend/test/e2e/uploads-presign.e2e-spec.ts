import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import type { CreatePresignedUploadResult } from "../../src/application/dto/create-presigned-upload.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
} from "../factories/user.factory";
import type { FakeFileStorageService } from "../fakes/fake-file-storage.service";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface PresignSuccessBody {
  success: true;
  data: CreatePresignedUploadResult;
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

describe("POST /api/v1/uploads/presign (e2e)", () => {
  const userId = DEFAULT_TEST_USER_ID;

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;
  let fileStorageService: FakeFileStorageService;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;
    fileStorageService = ctx.fileStorageService;

    userRepository.seed(
      buildStoredUser({
        id: userId,
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("requires valid active JWT authentication", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/webp",
        fileSize: 2048,
      })
      .expect(401);

    const body = res.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("issues presigned POST targeting private staging bucket and server-assigned staging key", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    const res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/webp",
        fileSize: 512_000,
      })
      .expect(200);

    const body = res.body as PresignSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data.uploadMethod).toBe("POST");
    expect(body.data.uploadUrl).toBe(
      "https://trytrial-test-private.s3.us-east-1.amazonaws.com",
    );
    expect(body.data.objectKey).toMatch(
      new RegExp(`^staging/users/${userId}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(body.data.objectKey.startsWith("public/")).toBe(false);
    expect(body.data.fields["Content-Type"]).toBe("image/webp");
    expect(body.data.fields["x-amz-meta-owner-id"]).toBe(userId);
    expect(body.data.fields["x-amz-meta-purpose"]).toBe("USER_PROFILE_IMAGE");
    expect(typeof body.data.uploadToken).toBe("string");
    expect(body.data.expiresInSeconds).toBe(300);
    expect(fileStorageService.createPresignedPostUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        bucketKind: "private",
      }),
    );
  });

  it("rejects unsupported MIME types, >5 MB fileSize, and malformed requests", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    const badMimeRes = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/svg+xml",
        fileSize: 2048,
      })
      .expect(400);
    expect((badMimeRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );

    const oversizeRes = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/png",
        fileSize: 5 * 1024 * 1024 + 1,
      })
      .expect(400);
    expect((oversizeRes.body as ErrorResponseBody).error.code).toBe(
      "FILE_VALIDATION_FAILED",
    );

    const invalidDtoRes = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/png",
        fileSize: 1024,
        objectKey: "client-spoofed-key",
      })
      .expect(400);
    expect((invalidDtoRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("rejects revoked or inactive users even with a signed access token", async () => {
    const token = await signTestAccessToken({
      sub: userId,
      email: "player@example.com",
      role: UserRole.USER,
    });

    authSessionStore.forceRevokeUser(userId);

    await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 2048,
      })
      .expect(401);
  });
});
