import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import * as argon2 from "argon2";
import * as dotenv from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";
import request from "supertest";
import type { App } from "supertest/types";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";
import type { CreatePresignedUploadResult } from "../../src/application/dto/create-presigned-upload.dto";
import type { UpdateOwnProfileImageResult } from "../../src/application/dto/update-own-profile-image.dto";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
} from "../../src/application/interfaces/auth-session-store.interface";
import { EMAIL_SENDER } from "../../src/application/interfaces/email-sender.interface";
import { FILE_STORAGE_SERVICE } from "../../src/application/interfaces/file-storage-service.interface";
import {
  type IImageValidator,
  IMAGE_VALIDATOR,
} from "../../src/application/interfaces/image-validator.interface";
import { PASSWORD_RESET_STORE } from "../../src/application/interfaces/password-reset-store.interface";
import {
  type ConsumeUploadTokenInput,
  type IUploadTokenStore,
  UPLOAD_TOKEN_STORE,
} from "../../src/application/interfaces/upload-token-store.interface";
import { VERIFICATION_STORE } from "../../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { S3FileStorageService } from "../../src/infrastructure/storage/s3-file-storage.service";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

interface StepResult {
  step: string;
  status: "PASS" | "FAIL";
  details: string;
}

async function uploadToS3PresignedPost(
  presign: CreatePresignedUploadResult,
  fileBytes: Uint8Array,
  filename: string,
): Promise<{ status: number; ok: boolean }> {
  const formData = new FormData();
  for (const [key, value] of Object.entries(presign.fields)) {
    formData.append(key, value);
  }
  const contentType =
    presign.fields["Content-Type"] ?? "application/octet-stream";
  formData.append(
    "file",
    new Blob([Buffer.from(fileBytes)], { type: contentType }),
    filename,
  );

  const response = await fetch(presign.uploadUrl, {
    method: presign.uploadMethod,
    body: formData,
  });

  return {
    status: response.status,
    ok: response.ok,
  };
}

async function main(): Promise<void> {
  const results: StepResult[] = [];
  const backendRoot = path.resolve(__dirname, "../..");
  const devEnvPath = path.resolve(backendRoot, ".env.development");
  if (!fs.existsSync(devEnvPath)) {
    throw new Error("backend/.env.development is required.");
  }

  const devEnv = dotenv.parse(fs.readFileSync(devEnvPath, "utf8"));
  const pgEnv = resolveSafePgTestEnv(backendRoot);

  const runtimeConfig: Record<string, string | undefined> = {
    NODE_ENV: "test",
    FRONTEND_ORIGIN: "http://localhost:5173",
    DATABASE_URL: pgEnv.databaseTestUrl,
    DIRECT_URL: pgEnv.directTestUrl ?? pgEnv.databaseTestUrl,
    JWT_ACCESS_SECRET:
      "workflow-test-access-secret-minimum-32-chars-long-1111",
    JWT_REFRESH_SECRET:
      "workflow-test-refresh-secret-minimum-32-chars-long-2222",
    JWT_ACCESS_EXPIRES_IN: "15m",
    JWT_REFRESH_EXPIRES_IN: "7d",
    OTP_HMAC_SECRET:
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    UPLOAD_TOKEN_SECRET: devEnv.UPLOAD_TOKEN_SECRET,
    STORAGE_REGION: devEnv.STORAGE_REGION,
    STORAGE_ACCESS_KEY_ID: devEnv.STORAGE_ACCESS_KEY_ID,
    STORAGE_SECRET_ACCESS_KEY: devEnv.STORAGE_SECRET_ACCESS_KEY,
    STORAGE_PUBLIC_BUCKET: devEnv.STORAGE_PUBLIC_BUCKET,
    STORAGE_PRIVATE_BUCKET: devEnv.STORAGE_PRIVATE_BUCKET,
    STORAGE_PUBLIC_BASE_URL: devEnv.STORAGE_PUBLIC_BASE_URL,
  };

  process.env.DATABASE_URL = pgEnv.databaseTestUrl;

  const consumedJtis = new Set<string>();
  const uploadTokenStoreStub: IUploadTokenStore = {
    consumeOnce: (input: ConsumeUploadTokenInput): Promise<boolean> => {
      if (!input.jti || consumedJtis.has(input.jti)) {
        return Promise.resolve(false);
      }
      consumedJtis.add(input.jti);
      return Promise.resolve(true);
    },
  };
  const authSessionStoreStub: IAuthSessionStore = {
    storeRefreshSession: () => Promise.resolve("STORED"),
    rotateRefreshSession: () => Promise.resolve("MISSING"),
    revokeRefreshSessionFamily: () => Promise.resolve(),
    revokeAllUserSessions: () => Promise.resolve(),
    getUserRevocationTimestamp: () => Promise.resolve(null),
    isUserRevoked: () => Promise.resolve(false),
  };

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(ConfigService)
    .useValue({
      get: (key: string) => runtimeConfig[key],
    })
    .overrideProvider(VERIFICATION_STORE)
    .useValue({})
    .overrideProvider(AUTH_SESSION_STORE)
    .useValue(authSessionStoreStub)
    .overrideProvider(PASSWORD_RESET_STORE)
    .useValue({})
    .overrideProvider(EMAIL_SENDER)
    .useValue({})
    .overrideProvider(UPLOAD_TOKEN_STORE)
    .useValue(uploadTokenStoreStub)
    .compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  const prisma = moduleRef.get(PrismaService);
  const s3Service = moduleRef.get<S3FileStorageService>(FILE_STORAGE_SERVICE);
  const imageValidator = moduleRef.get<IImageValidator>(IMAGE_VALIDATOR);

  const sanitizedOutputs: Array<{
    outputMimeType: string;
    width: number;
    height: number;
    bytes: Uint8Array;
  }> = [];
  const origValidate = imageValidator.validateAndSanitizeProfileImage.bind(
    imageValidator,
  );
  imageValidator.validateAndSanitizeProfileImage = async (
    bytes,
    constraints,
  ) => {
    const out = await origValidate(bytes, constraints);
    sanitizedOutputs.push(out);
    return out;
  };

  const deletedCalls: Array<{ bucketKind: string; objectKey: string }> = [];
  const origDelete = s3Service.deleteObject.bind(s3Service);
  s3Service.deleteObject = async (bucketKind, objectKey) => {
    await origDelete(bucketKind, objectKey);
    deletedCalls.push({ bucketKind, objectKey });
  };

  const uniqueSuffix = Date.now().toString(36);
  const testEmail = `s3-workflow-${uniqueSuffix}@example.com`;
  const testUserName = `s3_wf_${uniqueSuffix}`;
  const testPassword = "WorkflowPassword!123";
  const passwordHash = await argon2.hash(testPassword, {
    type: argon2.argon2id,
  });

  const createdPrivateKeys = new Set<string>();
  const createdPublicKeys = new Set<string>();
  let createdUserId: string | null = null;

  try {
    // 1. Seed & login temporary ACTIVE user in isolated PostgreSQL test DB
    const user = await prisma.user.create({
      data: {
        email: testEmail,
        passwordHash,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        profile: {
          create: {
            userName: testUserName,
            displayName: "S3 Workflow Test",
          },
        },
      },
    });
    createdUserId = user.id;

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: testEmail, password: testPassword })
      .expect(200);
    const accessToken = (
      loginRes.body as { data: { accessToken: string } }
    ).data.accessToken;

    results.push({
      step: "1. Authenticate test user via POST /auth/login",
      status: accessToken ? "PASS" : "FAIL",
      details: `userId=${createdUserId}, authenticated=true`,
    });

    // 2. Presign EXIF-rotated JPEG upload -> private staging
    const jpegWithExif = await sharp({
      create: {
        width: 40,
        height: 20,
        channels: 3,
        background: { r: 30, g: 140, b: 220 },
      },
    })
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: {
            Copyright: "EXIF-PRIVACY-TEST",
          },
        },
      })
      .toBuffer();

    const presign1Res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: jpegWithExif.byteLength,
      })
      .expect(200);
    const presign1 = (
      presign1Res.body as { data: CreatePresignedUploadResult }
    ).data;
    createdPrivateKeys.add(presign1.objectKey);

    const isStagingKey1 = presign1.objectKey.startsWith(
      `staging/users/${createdUserId}/`,
    );
    results.push({
      step: "2. Request presigned staging upload (#1 JPEG)",
      status: isStagingKey1 ? "PASS" : "FAIL",
      details: `key=${presign1.objectKey}, method=${presign1.uploadMethod}`,
    });

    // 3. Direct browser-style multipart POST to real AWS S3 private staging bucket
    const s3Post1 = await uploadToS3PresignedPost(
      presign1,
      jpegWithExif,
      "avatar.jpg",
    );
    results.push({
      step: "3. Direct multipart POST upload (#1) to real S3 private bucket",
      status: s3Post1.ok ? "PASS" : "FAIL",
      details: `s3ResponseStatus=${s3Post1.status}`,
    });
    if (!s3Post1.ok) {
      throw new Error(`S3 Presigned POST #1 failed with status ${s3Post1.status}`);
    }

    // 4-9. Confirm via PATCH /users/me/profile/image, inspect promoted S3 WebP, DB key, staging deletion
    const confirm1Res = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        objectKey: presign1.objectKey,
        uploadToken: presign1.uploadToken,
      })
      .expect(200);
    const confirm1 = (
      confirm1Res.body as { data: UpdateOwnProfileImageResult }
    ).data;
    createdPublicKeys.add(confirm1.profileImageKey);

    const publicPrefixOk1 =
      confirm1.profileImageKey.startsWith(`public/users/${createdUserId}/`) &&
      confirm1.profileImageKey.endsWith(".webp");
    results.push({
      step: "4. Confirm upload (#1) via PATCH /users/me/profile/image",
      status: publicPrefixOk1 ? "PASS" : "FAIL",
      details: `finalKey=${confirm1.profileImageKey}`,
    });

    const lastSanitized1 = sanitizedOutputs.at(0);
    const promotedMeta1 = lastSanitized1
      ? await sharp(Buffer.from(lastSanitized1.bytes)).metadata()
      : null;
    const sanitizedOk =
      promotedMeta1?.format === "webp" &&
      promotedMeta1.width === 20 &&
      promotedMeta1.height === 40 &&
      promotedMeta1.exif === undefined &&
      !Buffer.from(lastSanitized1?.bytes ?? [])
        .toString("latin1")
        .includes("EXIF-PRIVACY-TEST");

    let publicReadNote = "public-read-not-granted-by-iam";
    try {
      const remoteBytes = await s3Service.readObjectBytes(
        "public",
        confirm1.profileImageKey,
        5 * 1024 * 1024,
      );
      publicReadNote = `remoteBytesRead=${remoteBytes?.byteLength ?? 0}`;
    } catch {
      // Expected under least-privilege IAM when public bucket only grants PutObject + DeleteObject.
    }

    results.push({
      step: "5. Verify Sharp WebP format, EXIF orientation rotation (20x40), and metadata removal",
      status: sanitizedOk ? "PASS" : "FAIL",
      details: `format=${promotedMeta1?.format}, dimensions=${promotedMeta1?.width}x${promotedMeta1?.height}, hasExif=${Boolean(promotedMeta1?.exif)}, ${publicReadNote}`,
    });

    const dbProfile1 = await prisma.userProfile.findUnique({
      where: { userId: createdUserId },
      select: { profileImage: true },
    });
    results.push({
      step: "6. Verify PostgreSQL stores final object key (not full URL)",
      status: dbProfile1?.profileImage === confirm1.profileImageKey ? "PASS" : "FAIL",
      details: `storedValue=${dbProfile1?.profileImage ?? "null"}`,
    });

    const staging1After = await s3Service.headObject("private", presign1.objectKey);
    results.push({
      step: "7. Verify staging object (#1) deleted from S3 private bucket",
      status: staging1After === null ? "PASS" : "FAIL",
      details: `headObjectIsNull=${staging1After === null}`,
    });

    // 10. Upload second PNG image -> confirm replacement cleans up prior public key
    const pngBytes = await sharp({
      create: {
        width: 36,
        height: 36,
        channels: 4,
        background: { r: 220, g: 50, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const presign2Res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/png",
        fileSize: pngBytes.byteLength,
      })
      .expect(200);
    const presign2 = (
      presign2Res.body as { data: CreatePresignedUploadResult }
    ).data;
    createdPrivateKeys.add(presign2.objectKey);

    const s3Post2 = await uploadToS3PresignedPost(presign2, pngBytes, "avatar2.png");
    if (!s3Post2.ok) {
      throw new Error(`S3 Presigned POST #2 failed with status ${s3Post2.status}`);
    }

    const confirm2Res = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        objectKey: presign2.objectKey,
        uploadToken: presign2.uploadToken,
      })
      .expect(200);
    const confirm2 = (
      confirm2Res.body as { data: UpdateOwnProfileImageResult }
    ).data;
    createdPublicKeys.add(confirm2.profileImageKey);

    const prevPublicDeletedViaS3 = deletedCalls.some(
      (c) =>
        c.bucketKind === "public" && c.objectKey === confirm1.profileImageKey,
    );
    const staging2After = await s3Service.headObject("private", presign2.objectKey);
    const dbProfile2 = await prisma.userProfile.findUnique({
      where: { userId: createdUserId },
      select: { profileImage: true },
    });

    results.push({
      step: "8. Replace with PNG (#2) & verify previous public DeleteObject + staging cleanup",
      status:
        prevPublicDeletedViaS3 &&
        staging2After === null &&
        dbProfile2?.profileImage === confirm2.profileImageKey
          ? "PASS"
          : "FAIL",
      details: `previousPublicDeleteObjectSucceeded=${prevPublicDeletedViaS3}, stagingDeleted=${staging2After === null}, dbUpdated=${dbProfile2?.profileImage === confirm2.profileImageKey}`,
    });

    // 11. Reuse same upload token (#2) -> must fail 403
    const replayRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        objectKey: presign2.objectKey,
        uploadToken: presign2.uploadToken,
      })
      .expect(403);
    results.push({
      step: "9. Verify uploadToken single-use replay rejection",
      status: replayRes.status === 403 ? "PASS" : "FAIL",
      details: `replayStatus=${replayRes.status}`,
    });

    // 12. Invalid file uploaded to S3 staging -> rejected 400 & preserves current DB image
    const presign3Res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 256,
      })
      .expect(200);
    const presign3 = (
      presign3Res.body as { data: CreatePresignedUploadResult }
    ).data;
    createdPrivateKeys.add(presign3.objectKey);

    await uploadToS3PresignedPost(
      presign3,
      Buffer.from("this is malicious plain text, not an image"),
      "fake.jpg",
    );

    const invalidRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile/image")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({
        objectKey: presign3.objectKey,
        uploadToken: presign3.uploadToken,
      })
      .expect(400);

    const dbProfileAfterInvalid = await prisma.userProfile.findUnique({
      where: { userId: createdUserId },
      select: { profileImage: true },
    });
    const staging3After = await s3Service.headObject("private", presign3.objectKey);

    results.push({
      step: "10. Reject invalid staged upload, clean staging (#3), and preserve existing DB key",
      status:
        invalidRes.status === 400 &&
        staging3After === null &&
        dbProfileAfterInvalid?.profileImage === confirm2.profileImageKey
          ? "PASS"
          : "FAIL",
      details: `status=${invalidRes.status}, invalidStagingDeleted=${staging3After === null}, dbPreserved=${dbProfileAfterInvalid?.profileImage === confirm2.profileImageKey}`,
    });
  } finally {
    // Cleanup S3 objects
    for (const key of createdPrivateKeys) {
      await s3Service.deleteObject("private", key).catch(() => undefined);
    }
    for (const key of createdPublicKeys) {
      await s3Service.deleteObject("public", key).catch(() => undefined);
    }

    // Verify private cleanup & public DeleteObject calls (without assuming public s3:GetObject)
    let leftoverPrivateObjects = 0;
    for (const key of createdPrivateKeys) {
      if ((await s3Service.headObject("private", key).catch(() => null)) !== null) {
        leftoverPrivateObjects += 1;
      }
    }

    // Cleanup DB record (delete UserProfile first to satisfy FK constraint, plus any leftover s3-workflow-% test records)
    let dbCleaned = true;
    try {
      await prisma.userProfile.deleteMany({
        where: {
          OR: [
            ...(createdUserId ? [{ userId: createdUserId }] : []),
            { userName: { startsWith: "s3_wf_" } },
          ],
        },
      });
      await prisma.user.deleteMany({
        where: {
          OR: [
            ...(createdUserId ? [{ id: createdUserId }] : []),
            { email: { startsWith: "s3-workflow-" } },
          ],
        },
      });
      const remainingUsers = await prisma.user.count({
        where: { email: { startsWith: "s3-workflow-" } },
      });
      if (remainingUsers !== 0) {
        dbCleaned = false;
      }
    } catch {
      dbCleaned = false;
    }

    results.push({
      step: "11. Cleanup verification (S3 private + public DeleteObject + PostgreSQL test user)",
      status: leftoverPrivateObjects === 0 && dbCleaned ? "PASS" : "FAIL",
      details: `leftoverPrivateS3Objects=${leftoverPrivateObjects}, publicObjectsDeleteAttempted=${createdPublicKeys.size}, dbUserDeleted=${dbCleaned}`,
    });

    await app.close();
  }

  console.log("=== TryTrial Real AWS S3 Profile-Image Workflow Report ===");
  for (const r of results) {
    console.log(`[${r.status}] ${r.step} :: ${r.details}`);
  }

  if (results.some((r) => r.status === "FAIL")) {
    process.exitCode = 1;
  }
}

void main();
