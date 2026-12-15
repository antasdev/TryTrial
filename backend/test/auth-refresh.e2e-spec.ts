import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
  type RotateRefreshSessionStatus,
} from "../src/application/interfaces/auth-session-store.interface";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
  type VerifyAndReserveOtpStatus,
} from "../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type ActivatePendingUserOutcome,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";

interface InMemoryUser {
  userId: string;
  email: string;
  passwordHash: string | null;
  userName: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
}

interface InMemoryOtpRecord {
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  consumed: boolean;
}

interface InMemoryRefreshSession {
  tokenHash: string;
  status: "ACTIVE" | "REVOKED";
  expiresAtMs: number;
}

interface RefreshSuccessBody {
  success: true;
  data: {
    accessToken: string;
    expiresInSeconds: number;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/auth/refresh (e2e)", () => {
  const testAccessSecret = "e2e-refresh-access-secret-minimum-32-chars-1111";
  const testRefreshSecret = "e2e-refresh-signing-secret-minimum-32-chars-2222";
  const trustedOrigin = "http://localhost:5173";

  let app: INestApplication<App>;
  let usersByEmail: Map<string, InMemoryUser>;
  let otpByUserId: Map<string, InMemoryOtpRecord>;
  let lockByUserId: Map<string, string>;
  let sentOtpsByEmail: Map<string, string>;
  let sessionsByKey: Map<string, InMemoryRefreshSession>;
  let familiesByUserId: Map<string, Set<string>>;
  let revokedUsers: Set<string>;
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  beforeEach(async () => {
    usersByEmail = new Map();
    otpByUserId = new Map();
    lockByUserId = new Map();
    sentOtpsByEmail = new Map();
    sessionsByKey = new Map();
    familiesByUserId = new Map();
    revokedUsers = new Set();

    userRepository = {
      findById: jest.fn(),
      existsByEmail: jest.fn(async (email: string) =>
        Promise.resolve(usersByEmail.has(email)),
      ),
      existsByUserName: jest.fn(async (userName: string) =>
        Promise.resolve(
          Array.from(usersByEmail.values()).some(
            (u) => u.userName === userName,
          ),
        ),
      ),
      createPendingUserWithProfile: jest.fn(async (input) => {
        const userId = randomUUID();
        const created: InMemoryUser = {
          userId,
          email: input.email,
          passwordHash: input.passwordHash,
          userName: input.userName,
          displayName: input.displayName,
          role: UserRole.USER,
          status: AccountStatus.PENDING_VERIFICATION,
          emailVerifiedAt: null,
          erasureRequestedAt: null,
          erasureScheduledAt: null,
          erasureCompletedAt: null,
        };
        usersByEmail.set(input.email, created);
        return Promise.resolve({
          userId,
          email: created.email,
          role: created.role,
          status: created.status,
          userName: created.userName,
          displayName: created.displayName,
        });
      }),
      findForVerificationByEmail: jest.fn(async (email: string) => {
        const found = usersByEmail.get(email);
        if (!found) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(async (email: string) => {
        const found = usersByEmail.get(email);
        if (!found) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          passwordHash: found.passwordHash,
          role: found.role,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
          erasureRequestedAt: found.erasureRequestedAt,
          erasureScheduledAt: found.erasureScheduledAt,
          erasureCompletedAt: found.erasureCompletedAt,
          userName: found.userName,
          displayName: found.displayName,
        });
      }),
      findForSessionById: jest.fn(async (userId: string) => {
        const found = Array.from(usersByEmail.values()).find(
          (u) => u.userId === userId,
        );
        if (!found) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          role: found.role,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(
        async (
          userId: string,
          verifiedAt: Date,
        ): Promise<ActivatePendingUserOutcome> => {
          const found = Array.from(usersByEmail.values()).find(
            (u) => u.userId === userId,
          );
          if (!found) {
            return Promise.resolve({ status: "NOT_FOUND" });
          }
          found.status = AccountStatus.ACTIVE;
          found.emailVerifiedAt = verifiedAt;
          return Promise.resolve({
            status: "ACTIVATED",
            user: {
              userId: found.userId,
              email: found.email,
              status: found.status,
              emailVerifiedAt: found.emailVerifiedAt,
            },
          });
        },
      ),
    };

    verificationStore = {
      storePendingVerification: jest.fn(async (input) => {
        otpByUserId.set(input.userId, {
          otpHash: input.otpHash,
          attempts: 0,
          maxAttempts: input.maxAttempts,
          expiresAt: Date.now() + input.otpTtlSeconds * 1000,
          consumed: false,
        });
        return Promise.resolve();
      }),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
      verifyAndReserveOtp: jest.fn(
        async (input): Promise<VerifyAndReserveOtpStatus> => {
          const record = otpByUserId.get(input.userId);
          if (!record) return Promise.resolve("MISSING");
          if (record.consumed) return Promise.resolve("CONSUMED");
          if (record.expiresAt <= Date.now()) return Promise.resolve("EXPIRED");
          if (lockByUserId.has(input.userId)) {
            return Promise.resolve("IN_PROGRESS");
          }
          const a = Buffer.from(record.otpHash, "utf8");
          const b = Buffer.from(input.submittedOtpHash, "utf8");
          if (a.length !== b.length || !timingSafeEqual(a, b)) {
            record.attempts += 1;
            return Promise.resolve("MISMATCH");
          }
          lockByUserId.set(input.userId, input.lockToken);
          return Promise.resolve("RESERVED");
        },
      ),
      consumeVerifiedOtp: jest.fn(async (userId: string, lockToken: string) => {
        const record = otpByUserId.get(userId);
        if (record) {
          record.consumed = true;
          record.otpHash = "";
        }
        if (lockByUserId.get(userId) === lockToken) {
          lockByUserId.delete(userId);
        }
        return Promise.resolve();
      }),
      releaseOtpReservation: jest.fn().mockResolvedValue(undefined),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn(async (input) => {
        const sessionKey = `auth:refresh:${input.userId}:${input.familyId}`;
        sessionsByKey.set(sessionKey, {
          tokenHash: input.refreshTokenHash,
          status: "ACTIVE",
          expiresAtMs: Date.now() + input.ttlSeconds * 1000,
        });
        const set = familiesByUserId.get(input.userId) ?? new Set<string>();
        set.add(input.familyId);
        familiesByUserId.set(input.userId, set);
        return Promise.resolve();
      }),
      rotateRefreshSession: jest.fn(
        async (input): Promise<RotateRefreshSessionStatus> => {
          const sessionKey = `auth:refresh:${input.userId}:${input.familyId}`;
          const existing = sessionsByKey.get(sessionKey);
          if (!existing) {
            return Promise.resolve("MISSING");
          }
          if (existing.status !== "ACTIVE") {
            return Promise.resolve("REUSE_DETECTED");
          }
          if (existing.expiresAtMs <= Date.now()) {
            sessionsByKey.delete(sessionKey);
            return Promise.resolve("EXPIRED");
          }

          const a = Buffer.from(existing.tokenHash, "utf8");
          const b = Buffer.from(input.currentRefreshTokenHash, "utf8");
          if (a.length !== b.length || !timingSafeEqual(a, b)) {
            existing.status = "REVOKED";
            existing.tokenHash = "";
            familiesByUserId.get(input.userId)?.delete(input.familyId);
            return Promise.resolve("REUSE_DETECTED");
          }

          existing.tokenHash = input.newRefreshTokenHash;
          existing.expiresAtMs = Date.now() + input.ttlSeconds * 1000;
          return Promise.resolve("ROTATED");
        },
      ),
      revokeRefreshSessionFamily: jest.fn(
        async (userId: string, familyId: string) => {
          sessionsByKey.delete(`auth:refresh:${userId}:${familyId}`);
          familiesByUserId.get(userId)?.delete(familyId);
          return Promise.resolve();
        },
      ),
      revokeAllUserSessions: jest.fn(async (input) => {
        const familySet = familiesByUserId.get(input.userId);
        if (familySet) {
          for (const fid of familySet) {
            sessionsByKey.delete(`auth:refresh:${input.userId}:${fid}`);
          }
        }
        familiesByUserId.delete(input.userId);
        if (input.currentFamilyId) {
          sessionsByKey.delete(
            `auth:refresh:${input.userId}:${input.currentFamilyId}`,
          );
        }
        revokedUsers.add(input.userId);
        return Promise.resolve();
      }),
      isUserRevoked: jest.fn(async (userId: string) =>
        Promise.resolve(revokedUsers.has(userId)),
      ),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn(async (input) => {
        sentOtpsByEmail.set(input.email, input.otp);
        return Promise.resolve();
      }),
      sendPasswordReset: jest.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          const map: Record<string, string> = {
            NODE_ENV: "test",
            FRONTEND_ORIGIN: trustedOrigin,
            OTP_HMAC_SECRET: "test-otp-hmac-secret",
            JWT_ACCESS_SECRET: testAccessSecret,
            JWT_REFRESH_SECRET: testRefreshSecret,
            JWT_ACCESS_EXPIRES_IN: "15m",
            JWT_REFRESH_EXPIRES_IN: "7d",
          };
          return map[key];
        },
      })
      .overrideProvider(USER_REPOSITORY)
      .useValue(userRepository)
      .overrideProvider(VERIFICATION_STORE)
      .useValue(verificationStore)
      .overrideProvider(AUTH_SESSION_STORE)
      .useValue(authSessionStore)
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

  const extractSetCookies = (headers: Record<string, unknown>): string[] => {
    const raw = headers["set-cookie"];
    if (Array.isArray(raw)) {
      return raw.filter((item): item is string => typeof item === "string");
    }
    return typeof raw === "string" ? [raw] : [];
  };

  const extractCookieValue = (cookies: string[], name: string): string => {
    const entry = cookies.find((c) => c.startsWith(`${name}=`));
    if (!entry) {
      return "";
    }
    return entry.split(";")[0]?.slice(name.length + 1) ?? "";
  };

  const registerVerifyAndLogin = async (
    email = "player@example.com",
    userName = "rahul_kerala",
  ) => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "StrongPassword!123",
        userName,
        displayName: "Rahul Menon",
      })
      .expect(201);

    const otp = sentOtpsByEmail.get(email);
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email, otp })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: "StrongPassword!123" })
      .expect(200);

    const cookies = extractSetCookies(loginRes.headers);
    const refreshToken = extractCookieValue(cookies, "refreshToken");
    const csrfToken = extractCookieValue(cookies, "XSRF-TOKEN");

    return {
      userId: (loginRes.body as { data: { user: { id: string } } }).data.user
        .id,
      refreshToken,
      csrfToken,
    };
  };

  it("rotates refresh + CSRF cookies, updates Redis hash, returns new access JWT, and prevents old token reuse", async () => {
    const {
      userId,
      refreshToken: t1,
      csrfToken: csrf1,
    } = await registerVerifyAndLogin();

    const refreshRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`refreshToken=${t1}`, `XSRF-TOKEN=${csrf1}`])
      .set("X-CSRF-Token", csrf1)
      .expect(200);

    expect(refreshRes.headers["access-control-allow-origin"]).toBe(
      trustedOrigin,
    );
    expect(refreshRes.headers["access-control-allow-credentials"]).toBe("true");

    const body = refreshRes.body as RefreshSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data.expiresInSeconds).toBe(900);
    expect(Object.keys(body.data).sort()).toEqual([
      "accessToken",
      "expiresInSeconds",
    ]);
    expect("refreshToken" in body.data).toBe(false);
    expect("csrfToken" in body.data).toBe(false);

    const jwtVerifier = new JwtService();
    const accessClaims = await jwtVerifier.verifyAsync<{
      sub: string;
      role: string;
    }>(body.data.accessToken, { secret: testAccessSecret });
    expect(accessClaims.sub).toBe(userId);
    expect(accessClaims.role).toBe(UserRole.USER);

    const cookies = extractSetCookies(refreshRes.headers);
    const refreshCookie = cookies.find((c) => c.startsWith("refreshToken="));
    const csrfCookie = cookies.find((c) => c.startsWith("XSRF-TOKEN="));
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("Path=/api/v1/auth");
    expect(refreshCookie).toContain("SameSite=Lax");
    expect(csrfCookie).not.toContain("HttpOnly");
    expect(csrfCookie).toContain("Path=/");
    expect(csrfCookie).toContain("SameSite=Lax");

    const t2 = extractCookieValue(cookies, "refreshToken");
    const csrf2 = extractCookieValue(cookies, "XSRF-TOKEN");
    expect(t2).not.toBe(t1);
    expect(csrf2).not.toBe(csrf1);

    const t2Payload = await jwtVerifier.verifyAsync<{
      sub: string;
      fid: string;
      type: string;
    }>(t2, { secret: testRefreshSecret });
    const storedSession = sessionsByKey.get(
      `auth:refresh:${userId}:${t2Payload.fid}`,
    );
    const expectedT2Hash = createHmac("sha256", testRefreshSecret)
      .update(t2)
      .digest("hex");
    expect(storedSession?.tokenHash).toBe(expectedT2Hash);

    // Valid follow-up rotation using t2 succeeds
    const refreshRes2 = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`refreshToken=${t2}`, `XSRF-TOKEN=${csrf2}`])
      .set("X-CSRF-Token", csrf2)
      .expect(200);
    const cookies2 = extractSetCookies(refreshRes2.headers);
    const t3 = extractCookieValue(cookies2, "refreshToken");
    const csrf3 = extractCookieValue(cookies2, "XSRF-TOKEN");

    // Replaying t1 triggers reuse detection, revokes the entire family, and clears cookies
    const reuseRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`refreshToken=${t1}`, `XSRF-TOKEN=${csrf3}`])
      .set("X-CSRF-Token", csrf3)
      .expect(401);

    expect((reuseRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_REUSE_DETECTED",
    );
    const clearedCookies = extractSetCookies(reuseRes.headers);
    expect(clearedCookies.some((c) => c.startsWith("refreshToken=;"))).toBe(
      true,
    );
    expect(clearedCookies.some((c) => c.startsWith("XSRF-TOKEN=;"))).toBe(true);
    expect(
      sessionsByKey.get(`auth:refresh:${userId}:${t2Payload.fid}`)?.status,
    ).toBe("REVOKED");

    // Even t3 from the compromised family is now rejected
    const revokedFamilyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`refreshToken=${t3}`, `XSRF-TOKEN=${csrf3}`])
      .set("X-CSRF-Token", csrf3)
      .expect(401);
    expect((revokedFamilyRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_REUSE_DETECTED",
    );
  });

  it("allows only one winner under concurrent refresh requests with the same token", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin();

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", trustedOrigin)
        .set("Cookie", [
          `refreshToken=${refreshToken}`,
          `XSRF-TOKEN=${csrfToken}`,
        ])
        .set("X-CSRF-Token", csrfToken),
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", trustedOrigin)
        .set("Cookie", [
          `refreshToken=${refreshToken}`,
          `XSRF-TOKEN=${csrfToken}`,
        ])
        .set("X-CSRF-Token", csrfToken),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
    const failureRes = r1.status === 401 ? r1 : r2;
    expect((failureRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_REUSE_DETECTED",
    );
  });

  it("rejects CSRF mismatch, untrusted Origin, or missing Origin+Referer with 403 CSRF_TOKEN_INVALID without clearing cookies", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin();

    const csrfMismatchRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", "wrong-csrf-token-value-123456")
      .expect(403);
    expect((csrfMismatchRes.body as ErrorResponseBody).error.code).toBe(
      "CSRF_TOKEN_INVALID",
    );
    expect(csrfMismatchRes.headers["set-cookie"]).toBeUndefined();

    const evilOriginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "https://evil.example.com")
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(403);
    expect((evilOriginRes.body as ErrorResponseBody).error.code).toBe(
      "CSRF_TOKEN_INVALID",
    );
    expect(evilOriginRes.headers["set-cookie"]).toBeUndefined();

    const missingOriginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(403);
    expect((missingOriginRes.body as ErrorResponseBody).error.code).toBe(
      "CSRF_TOKEN_INVALID",
    );
    expect(missingOriginRes.headers["set-cookie"]).toBeUndefined();
  });

  it("reads refreshToken strictly from HttpOnly cookie, clears cookies on missing/invalid cookie", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin();

    const bodyTokenRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`XSRF-TOKEN=${csrfToken}`])
      .set("X-CSRF-Token", csrfToken)
      .send({ refreshToken })
      .expect(401);

    expect((bodyTokenRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_INVALID",
    );
    const cleared = extractSetCookies(bodyTokenRes.headers);
    expect(cleared.some((c) => c.startsWith("refreshToken=;"))).toBe(true);
    expect(cleared.some((c) => c.startsWith("XSRF-TOKEN=;"))).toBe(true);

    const invalidJwtRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        "refreshToken=tampered.invalid.jwt",
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(401);
    expect((invalidJwtRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_INVALID",
    );
    expect(extractSetCookies(invalidJwtRes.headers).length).toBe(2);
  });

  it("revokes all sessions and clears cookies when PostgreSQL user becomes BLOCKED or INACTIVE", async () => {
    const { userId, refreshToken, csrfToken } = await registerVerifyAndLogin();
    const user = usersByEmail.get("player@example.com");
    if (user) {
      user.status = AccountStatus.BLOCKED;
    }

    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
    expect(revokedUsers.has(userId)).toBe(true);
    expect(sessionsByKey.size).toBe(0);
    expect(extractSetCookies(blockedRes.headers).length).toBe(2);

    const {
      userId: inactiveUserId,
      refreshToken: tInactive,
      csrfToken: csrfInactive,
    } = await registerVerifyAndLogin("inactive@example.com", "inactive_user");
    const inactiveUser = usersByEmail.get("inactive@example.com");
    if (inactiveUser) {
      inactiveUser.status = AccountStatus.INACTIVE;
    }

    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${tInactive}`,
        `XSRF-TOKEN=${csrfInactive}`,
      ])
      .set("X-CSRF-Token", csrfInactive)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
    expect(revokedUsers.has(inactiveUserId)).toBe(true);
    expect(extractSetCookies(inactiveRes.headers).length).toBe(2);
  });

  it("returns 500 without clearing cookies or leaking secrets when Redis or PostgreSQL fails", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin();

    authSessionStore.rotateRefreshSession.mockRejectedValueOnce(
      new Error("Redis ECONNREFUSED"),
    );
    const redisFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(500);
    expect((redisFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(redisFailRes.headers["set-cookie"]).toBeUndefined();
    const redisText = JSON.stringify(redisFailRes.body);
    expect(redisText).not.toContain(testAccessSecret);
    expect(redisText).not.toContain(testRefreshSecret);
    expect(redisText).not.toContain(refreshToken);

    userRepository.findForSessionById.mockRejectedValueOnce(
      new Error("PostgreSQL connection terminated"),
    );
    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(500);
    expect((dbFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(dbFailRes.headers["set-cookie"]).toBeUndefined();
  });
});
