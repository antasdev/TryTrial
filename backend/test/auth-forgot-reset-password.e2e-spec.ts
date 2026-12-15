import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { createHash } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import type { IAuthSessionStore } from "../src/application/interfaces/auth-session-store.interface";
import { AUTH_SESSION_STORE } from "../src/application/interfaces/auth-session-store.interface";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  PASSWORD_RESET_STORE,
  type IPasswordResetStore,
} from "../src/application/interfaces/password-reset-store.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
} from "../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";
import { Argon2PasswordHasher } from "../src/infrastructure/security/argon2-password-hasher";

interface InMemoryUser {
  userId: string;
  email: string;
  passwordHash: string | null;
  userName: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

interface InMemoryResetRecord {
  userId: string;
  emailHash: string;
  status: "PENDING" | "COMMITTING" | "CONSUMED";
  lockToken: string | null;
  superseded?: boolean;
  expiresAtMs: number;
}

interface ForgotSuccessBody {
  success: true;
  data: { requested: boolean; message: string };
}

interface ResetSuccessBody {
  success: true;
  data: { passwordReset: boolean; message: string };
}

interface LoginSuccessBody {
  success: true;
  data: { accessToken: string };
}

interface ErrorResponseBody {
  success: false;
  error: { code: string; message: string };
}

describe("POST /api/v1/auth/forgot-password & reset-password (e2e)", () => {
  let app: INestApplication<App>;
  let usersByEmail: Map<string, InMemoryUser>;
  let resetTokensByHash: Map<string, InMemoryResetRecord>;
  let userTokenPointers: Map<string, string>;
  let cooldownEmails: Set<string>;
  let refreshFamilies: Map<string, Map<string, string>>;
  let revokedBeforeByUser: Map<string, number>;
  let sentResetUrlsByEmail: Map<string, string[]>;

  let userRepository: jest.Mocked<IUserRepository>;
  let passwordResetStore: jest.Mocked<IPasswordResetStore>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  const activeUserId = "550e8400-e29b-41d4-a716-446655440000";
  const activeEmail = "rahul@example.com";
  const initialPassword = "StrongPassword!123";
  const updatedPassword = "NewStrongPassword!456";

  const extractTokenFromUrl = (url: string): string => {
    const parsed = new URL(url);
    expect(parsed.search).toBe("");
    const fragment = parsed.hash.startsWith("#")
      ? parsed.hash.slice(1)
      : parsed.hash;
    return new URLSearchParams(fragment).get("token") ?? "";
  };

  beforeEach(async () => {
    const hasher = new Argon2PasswordHasher();
    const initialHash = await hasher.hash(initialPassword);

    usersByEmail = new Map([
      [
        activeEmail,
        {
          userId: activeUserId,
          email: activeEmail,
          passwordHash: initialHash,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        },
      ],
      [
        "pending@example.com",
        {
          userId: "550e8400-e29b-41d4-a716-446655440001",
          email: "pending@example.com",
          passwordHash: initialHash,
          userName: "pending_user",
          displayName: "Pending User",
          role: UserRole.USER,
          status: AccountStatus.PENDING_VERIFICATION,
          emailVerifiedAt: null,
        },
      ],
    ]);

    resetTokensByHash = new Map();
    userTokenPointers = new Map();
    cooldownEmails = new Set();
    refreshFamilies = new Map();
    revokedBeforeByUser = new Map();
    sentResetUrlsByEmail = new Map();

    userRepository = {
      findById: jest.fn((id) => {
        const found = Array.from(usersByEmail.values()).find(
          (u) => u.userId === id,
        );
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          id: found.userId,
          email: found.email,
          role: found.role,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
          blockedAt: null,
          erasureRequestedAt: null,
          erasureScheduledAt: null,
          erasureCancelledAt: null,
          erasureCompletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }),
      existsByEmail: jest.fn(),
      existsByUserName: jest.fn(),
      createPendingUserWithProfile: jest.fn(),
      findForVerificationByEmail: jest.fn(),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn((email) => {
        const found = usersByEmail.get(email);
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          passwordHash: found.passwordHash,
          role: found.role,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
          erasureRequestedAt: null,
          erasureScheduledAt: null,
          erasureCompletedAt: null,
          userName: found.userName,
          displayName: found.displayName,
        });
      }),
      findForSessionById: jest.fn((id) => {
        const found = Array.from(usersByEmail.values()).find(
          (u) => u.userId === id,
        );
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          role: found.role,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForPasswordResetByEmail: jest.fn((email) => {
        const found = usersByEmail.get(email);
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          displayName: found.displayName,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForPasswordResetById: jest.fn((id) => {
        const found = Array.from(usersByEmail.values()).find(
          (u) => u.userId === id,
        );
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          displayName: found.displayName,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      updatePasswordHash: jest.fn((id, passwordHash) => {
        const found = Array.from(usersByEmail.values()).find(
          (u) => u.userId === id && u.status === AccountStatus.ACTIVE,
        );
        if (!found) return Promise.resolve(false);
        found.passwordHash = passwordHash;
        return Promise.resolve(true);
      }),
      activatePendingUser: jest.fn(),
    };

    passwordResetStore = {
      checkAndRecordCooldown: jest.fn((input) => {
        if (cooldownEmails.has(input.emailHash)) {
          return Promise.resolve({
            status: "COOLDOWN_ACTIVE" as const,
            retryAfterSeconds: 60,
          });
        }
        cooldownEmails.add(input.emailHash);
        return Promise.resolve({ status: "ALLOWED" as const });
      }),
      issueResetToken: jest.fn((input) => {
        const prev = userTokenPointers.get(input.userId);
        if (prev && prev !== input.tokenHash) {
          const prevRecord = resetTokensByHash.get(prev);
          if (prevRecord?.status === "COMMITTING") {
            prevRecord.superseded = true;
          } else {
            resetTokensByHash.delete(prev);
          }
        }
        resetTokensByHash.set(input.tokenHash, {
          userId: input.userId,
          emailHash: input.emailHash,
          status: "PENDING",
          lockToken: null,
          expiresAtMs: Date.now() + input.ttlSeconds * 1000,
        });
        userTokenPointers.set(input.userId, input.tokenHash);
        return Promise.resolve();
      }),
      rollbackIssuedToken: jest.fn((tokenHash, userId, _emailHash) => {
        void _emailHash;
        resetTokensByHash.delete(tokenHash);
        if (userTokenPointers.get(userId) === tokenHash) {
          userTokenPointers.delete(userId);
        }
        return Promise.resolve();
      }),
      reserveResetToken: jest.fn((input) => {
        const record = resetTokensByHash.get(input.tokenHash);
        if (!record) return Promise.resolve({ status: "MISSING" as const });
        if (record.superseded) {
          resetTokensByHash.delete(input.tokenHash);
          return Promise.resolve({ status: "MISSING" as const });
        }
        if (record.status === "CONSUMED") {
          return Promise.resolve({ status: "CONSUMED" as const });
        }
        if (record.status === "COMMITTING") {
          return Promise.resolve({ status: "IN_PROGRESS" as const });
        }
        if (record.expiresAtMs <= Date.now()) {
          resetTokensByHash.delete(input.tokenHash);
          return Promise.resolve({ status: "EXPIRED" as const });
        }
        record.status = "COMMITTING";
        record.lockToken = input.lockToken;
        return Promise.resolve({
          status: "RESERVED" as const,
          userId: record.userId,
        });
      }),
      confirmResetTokenReservation: jest.fn((tokenHash, lockToken) => {
        const record = resetTokensByHash.get(tokenHash);
        return Promise.resolve(
          Boolean(
            record &&
            !record.superseded &&
            record.status === "COMMITTING" &&
            record.lockToken === lockToken,
          ),
        );
      }),
      releaseResetTokenReservation: jest.fn((tokenHash, lockToken) => {
        const record = resetTokensByHash.get(tokenHash);
        if (
          record &&
          record.status === "COMMITTING" &&
          record.lockToken === lockToken
        ) {
          if (record.superseded) {
            resetTokensByHash.delete(tokenHash);
          } else {
            record.status = "PENDING";
            record.lockToken = null;
          }
        }
        return Promise.resolve();
      }),
      consumeResetToken: jest.fn((tokenHash, userId, lockToken) => {
        const record = resetTokensByHash.get(tokenHash);
        if (
          !record ||
          record.status !== "COMMITTING" ||
          record.lockToken !== lockToken
        ) {
          return Promise.resolve(false);
        }
        record.status = "CONSUMED";
        record.userId = "";
        record.lockToken = null;
        if (userTokenPointers.get(userId) === tokenHash) {
          userTokenPointers.delete(userId);
        }
        return Promise.resolve(true);
      }),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn((input) => {
        const currentRevoked = revokedBeforeByUser.get(input.userId) ?? 0;
        const expected = input.expectedRevokedBeforeMs ?? 0;
        if (currentRevoked > expected) {
          return Promise.resolve("REVOKED" as const);
        }
        const fam =
          refreshFamilies.get(input.userId) ?? new Map<string, string>();
        fam.set(input.familyId, input.refreshTokenHash);
        refreshFamilies.set(input.userId, fam);
        return Promise.resolve("STORED" as const);
      }),
      rotateRefreshSession: jest.fn((input) => {
        if (input.expectedRevokedBeforeMs !== undefined) {
          const currentRevoked = revokedBeforeByUser.get(input.userId) ?? 0;
          if (currentRevoked > input.expectedRevokedBeforeMs) {
            refreshFamilies.get(input.userId)?.delete(input.familyId);
            return Promise.resolve("MISSING" as const);
          }
        }
        const fam = refreshFamilies.get(input.userId);
        if (!fam || !fam.has(input.familyId)) {
          return Promise.resolve("MISSING" as const);
        }
        fam.set(input.familyId, input.newRefreshTokenHash);
        return Promise.resolve("ROTATED" as const);
      }),
      revokeRefreshSessionFamily: jest.fn((userId, familyId) => {
        refreshFamilies.get(userId)?.delete(familyId);
        return Promise.resolve();
      }),
      revokeAllUserSessions: jest.fn((input) => {
        refreshFamilies.delete(input.userId);
        const existing = revokedBeforeByUser.get(input.userId) ?? 0;
        const candidate = input.revokedBeforeMs ?? Date.now();
        const nextRevoked = existing >= candidate ? existing + 1 : candidate;
        revokedBeforeByUser.set(input.userId, nextRevoked);
        return Promise.resolve();
      }),
      getUserRevocationTimestamp: jest.fn((userId) =>
        Promise.resolve(revokedBeforeByUser.get(userId) ?? null),
      ),
      isUserRevoked: jest.fn((userId, tokenIssuedAtMs) => {
        const revokedBefore = revokedBeforeByUser.get(userId);
        if (revokedBefore === undefined) {
          return Promise.resolve(false);
        }
        if (tokenIssuedAtMs === undefined) {
          return Promise.resolve(true);
        }
        return Promise.resolve(tokenIssuedAtMs <= revokedBefore);
      }),
    };

    const verificationStore: jest.Mocked<IVerificationStore> = {
      storePendingVerification: jest.fn(),
      clearResendCooldown: jest.fn(),
      verifyAndReserveOtp: jest.fn(),
      consumeVerifiedOtp: jest.fn(),
      releaseOtpReservation: jest.fn(),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn(),
      sendPasswordReset: jest.fn((input) => {
        const list = sentResetUrlsByEmail.get(input.email) ?? [];
        list.push(input.resetUrl);
        sentResetUrlsByEmail.set(input.email, list);
        return Promise.resolve();
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          const map: Record<string, string> = {
            NODE_ENV: "test",
            FRONTEND_ORIGIN: "http://localhost:5173",
            JWT_ACCESS_SECRET: "e2e-test-access-secret-32-characters-min",
            JWT_REFRESH_SECRET: "e2e-test-refresh-secret-32-characters-min",
            JWT_ACCESS_EXPIRES_IN: "15m",
            JWT_REFRESH_EXPIRES_IN: "7d",
            PASSWORD_RESET_TTL_SECONDS: "900",
          };
          return map[key];
        },
      })
      .overrideProvider(USER_REPOSITORY)
      .useValue(userRepository)
      .overrideProvider(PASSWORD_RESET_STORE)
      .useValue(passwordResetStore)
      .overrideProvider(AUTH_SESSION_STORE)
      .useValue(authSessionStore)
      .overrideProvider(VERIFICATION_STORE)
      .useValue(verificationStore)
      .overrideProvider(EMAIL_SENDER)
      .useValue(emailSender)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it("returns identical generic 200 responses for known, unknown, unverified, and SMTP-failing forgot-password requests", async () => {
    const knownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "unknown@example.com" })
      .expect(200);

    const pendingRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "pending@example.com" })
      .expect(200);

    expect((knownRes.body as ForgotSuccessBody).data).toEqual(
      (unknownRes.body as ForgotSuccessBody).data,
    );
    expect((knownRes.body as ForgotSuccessBody).data).toEqual(
      (pendingRes.body as ForgotSuccessBody).data,
    );
    expect(sentResetUrlsByEmail.get(activeEmail)).toHaveLength(1);
    expect(sentResetUrlsByEmail.get("unknown@example.com")).toBeUndefined();
    expect(sentResetUrlsByEmail.get("pending@example.com")).toBeUndefined();

    // Cooldown enforced identically for unknown emails
    const cooldownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "unknown@example.com" })
      .expect(429);
    expect((cooldownRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_COOLDOWN",
    );
  });

  it("preserves cooldown after SMTP failure so unknown and registered emails behave identically", async () => {
    emailSender.sendPasswordReset
      .mockRejectedValueOnce(new Error("SMTP unavailable"))
      .mockRejectedValueOnce(new Error("SMTP unavailable"));

    const smtpFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);
    expect((smtpFailRes.body as ForgotSuccessBody).data).toEqual({
      requested: true,
      message:
        "If an account with that email exists, password reset instructions have been sent.",
    });
    expect(resetTokensByHash.size).toBe(0);

    // Cooldown remains active identically to unknown emails (no enumeration leak)
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(429);
    expect((retryRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_COOLDOWN",
    );
  });

  it("completes reset-password, revokes pre-reset access/refresh sessions, immediately allows new-password login + GET /auth/me, and prevents token reuse", async () => {
    // 1. User logs in to create an active session (access token + refresh family)
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: initialPassword })
      .expect(200);

    const oldAccessToken = (loginRes.body as LoginSuccessBody).data.accessToken;
    const setCookies = loginRes.headers["set-cookie"] as unknown as string[];
    expect(refreshFamilies.get(activeUserId)?.size).toBe(1);

    // Confirm old access token works before reset
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldAccessToken}`)
      .expect(200);

    // 2. Request password reset (URL uses #token= fragment)
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const resetUrl = sentResetUrlsByEmail.get(activeEmail)?.[0] ?? "";
    expect(resetUrl).toContain("/reset-password#token=");
    const rawToken = extractTokenFromUrl(resetUrl);
    expect(rawToken.length).toBeGreaterThanOrEqual(16);

    // Raw token must never be stored in Redis directly
    const rawSha = createHash("sha256").update(rawToken).digest("hex");
    expect(resetTokensByHash.has(rawSha)).toBe(true);
    expect(resetTokensByHash.has(rawToken)).toBe(false);

    // 3. Reject weak password
    const weakRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "weak" })
      .expect(400);
    expect((weakRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // 4. Reset password succeeds
    const resetRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: updatedPassword })
      .expect(200);
    expect((resetRes.body as ResetSuccessBody).data.passwordReset).toBe(true);
    expect(resetRes.headers["set-cookie"]).toBeUndefined(); // Does NOT auto-login

    // 5. All refresh sessions & existing access tokens are immediately revoked
    expect(refreshFamilies.get(activeUserId)).toBeUndefined();
    expect(revokedBeforeByUser.get(activeUserId)).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldAccessToken}`)
      .expect(401);

    const csrfCookie = setCookies
      .find((c) => c.startsWith("XSRF-TOKEN="))
      ?.split(";")[0]
      ?.split("=")[1];

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:5173")
      .set(
        "Cookie",
        setCookies.map((c) => c.split(";")[0]),
      )
      .set("X-CSRF-Token", csrfCookie ?? "")
      .expect(401);

    // 6. Token cannot be reused
    const reuseRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "AnotherPassword!789" })
      .expect(400);
    expect((reuseRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_TOKEN_INVALID",
    );

    // 7. Old password fails; new password logs in AND immediately accesses /auth/me
    await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: initialPassword })
      .expect(401);

    const newLoginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: updatedPassword })
      .expect(200);
    const newAccessToken = (newLoginRes.body as LoginSuccessBody).data
      .accessToken;

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${newAccessToken}`)
      .expect(200);
  });

  it("prevents concurrent old-password login during password reset from creating a surviving session", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken = extractTokenFromUrl(
      sentResetUrlsByEmail.get(activeEmail)?.[0] ?? "",
    );

    // Simulate slow DB read / Argon2 verification on concurrent old-password login
    const originalFindForLogin = userRepository.findForLoginByEmail;
    userRepository.findForLoginByEmail.mockImplementationOnce(async (email) => {
      const record = await originalFindForLogin(email);
      await new Promise((resolve) => setTimeout(resolve, 40));
      return record;
    });

    const [concurrentLoginRes, resetRes] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: activeEmail, password: initialPassword }),
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: updatedPassword }),
    ]);

    expect(resetRes.status).toBe(200);

    // Either the concurrent old-password login failed (401) or if it finished
    // before post-commit revocation, its issued tokens and session family were revoked.
    if (concurrentLoginRes.status === 200) {
      const leakedAccessToken = (concurrentLoginRes.body as LoginSuccessBody)
        .data.accessToken;
      await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${leakedAccessToken}`)
        .expect(401);
      expect(refreshFamilies.get(activeUserId)).toBeUndefined();
    } else {
      expect(concurrentLoginRes.status).toBe(401);
    }

    // Legitimate new-password login still works immediately afterwards
    const postResetLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: updatedPassword })
      .expect(200);
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set(
        "Authorization",
        `Bearer ${(postResetLogin.body as LoginSuccessBody).data.accessToken}`,
      )
      .expect(200);
  });

  it("handles concurrent reset attempts, DB failure preservation, and post-DB Redis consumption failure safely", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken = extractTokenFromUrl(
      sentResetUrlsByEmail.get(activeEmail)?.[0] ?? "",
    );

    // 1. DB failure before updating password preserves valid token for retry
    userRepository.updatePasswordHash.mockRejectedValueOnce(
      new Error("Temporary DB failure"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: updatedPassword })
      .expect(500);

    // 2. Concurrent requests with preserved valid token: only one succeeds
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: updatedPassword }),
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: "OtherPassword!999" }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    // 3. New token where Redis consume fails AFTER DB update: returns 503 and token remains non-reusable
    cooldownEmails.clear();
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken2 = extractTokenFromUrl(
      sentResetUrlsByEmail.get(activeEmail)?.[1] ?? "",
    );

    passwordResetStore.consumeResetToken.mockRejectedValue(
      new Error("Redis outage"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken2, newPassword: "ThirdPassword!111" })
      .expect(503);

    // Attempting to reuse rawToken2 must still fail (COMMITTING state never reverts to PENDING)
    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken2, newPassword: "FourthPassword!222" })
      .expect(400);
  });
});
