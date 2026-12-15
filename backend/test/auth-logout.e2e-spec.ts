import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID, timingSafeEqual } from "node:crypto";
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

interface LogoutSuccessBody {
  success: true;
  data: {
    loggedOut: boolean;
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

describe("POST /api/v1/auth/logout (e2e)", () => {
  const testAccessSecret = "e2e-logout-access-secret-minimum-32-chars-1111";
  const testRefreshSecret = "e2e-logout-refresh-secret-minimum-32-chars-2222";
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
          if (!existing) return Promise.resolve("MISSING");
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
        familiesByUserId.delete(input.userId);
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
    if (!entry) return "";
    return entry.split(";")[0]?.slice(name.length + 1) ?? "";
  };

  const registerAndVerify = async (email = "player@example.com") => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "StrongPassword!123",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      })
      .expect(201);

    const otp = sentOtpsByEmail.get(email);
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email, otp })
      .expect(200);
  };

  const loginSession = async (email = "player@example.com") => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email, password: "StrongPassword!123" })
      .expect(200);
    const cookies = extractSetCookies(res.headers);
    return {
      userId: (res.body as { data: { user: { id: string } } }).data.user.id,
      refreshToken: extractCookieValue(cookies, "refreshToken"),
      csrfToken: extractCookieValue(cookies, "XSRF-TOKEN"),
    };
  };

  it("revokes only the active session family, clears auth cookies, and keeps other device sessions active", async () => {
    await registerAndVerify();
    const session1 = await loginSession();
    const session2 = await loginSession();

    expect(familiesByUserId.get(session1.userId)?.size).toBe(2);

    const logoutRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${session1.refreshToken}`,
        `XSRF-TOKEN=${session1.csrfToken}`,
      ])
      .set("X-CSRF-Token", session1.csrfToken)
      .expect(200);

    const body = logoutRes.body as LogoutSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ loggedOut: true });
    expect("refreshToken" in body.data).toBe(false);

    const clearedCookies = extractSetCookies(logoutRes.headers);
    const clearedRefresh = clearedCookies.find((c) =>
      c.startsWith("refreshToken=;"),
    );
    const clearedCsrf = clearedCookies.find((c) =>
      c.startsWith("XSRF-TOKEN=;"),
    );
    expect(clearedRefresh).toContain("HttpOnly");
    expect(clearedRefresh).toContain("Path=/api/v1/auth");
    expect(clearedRefresh).toContain("SameSite=Lax");
    expect(clearedCsrf).not.toContain("HttpOnly");
    expect(clearedCsrf).toContain("Path=/");
    expect(clearedCsrf).toContain("SameSite=Lax");

    // Logged-out session 1 can no longer refresh
    const refresh1Res = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${session1.refreshToken}`,
        `XSRF-TOKEN=${session1.csrfToken}`,
      ])
      .set("X-CSRF-Token", session1.csrfToken)
      .expect(401);
    expect((refresh1Res.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_INVALID",
    );

    // Other active session 2 continues working normally
    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${session2.refreshToken}`,
        `XSRF-TOKEN=${session2.csrfToken}`,
      ])
      .set("X-CSRF-Token", session2.csrfToken)
      .expect(200);
  });

  it("handles missing, invalid, expired, or body-supplied refresh tokens safely and clears cookies", async () => {
    await registerAndVerify();
    const session = await loginSession();

    const csrfOnly = "valid-csrf-token-123456";
    // Missing refresh cookie (even if sent in JSON body) -> ignores body, clears cookies, returns loggedOut: true
    const missingCookieRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`XSRF-TOKEN=${csrfOnly}`])
      .set("X-CSRF-Token", csrfOnly)
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    expect((missingCookieRes.body as LogoutSuccessBody).data).toEqual({
      loggedOut: true,
    });
    expect(extractSetCookies(missingCookieRes.headers).length).toBe(2);
    // Original session remains untouched because body token was ignored
    expect(familiesByUserId.get(session.userId)?.size).toBe(1);

    // Invalid refresh JWT
    const invalidJwtRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        "refreshToken=tampered.invalid.jwt",
        `XSRF-TOKEN=${csrfOnly}`,
      ])
      .set("X-CSRF-Token", csrfOnly)
      .expect(200);
    expect((invalidJwtRes.body as LogoutSuccessBody).data).toEqual({
      loggedOut: true,
    });
    expect(extractSetCookies(invalidJwtRes.headers).length).toBe(2);

    // Expired refresh JWT
    const jwtSigner = new JwtService();
    const expiredJwt = await jwtSigner.signAsync(
      {
        sub: session.userId,
        fid: randomUUID(),
        jti: randomUUID(),
        type: "refresh",
      },
      { secret: testRefreshSecret, expiresIn: -10 },
    );
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [`refreshToken=${expiredJwt}`, `XSRF-TOKEN=${csrfOnly}`])
      .set("X-CSRF-Token", csrfOnly)
      .expect(200);
    expect((expiredRes.body as LogoutSuccessBody).data).toEqual({
      loggedOut: true,
    });
    expect(extractSetCookies(expiredRes.headers).length).toBe(2);
  });

  it("rejects invalid CSRF token or untrusted/missing Origin with 403 CSRF_TOKEN_INVALID without clearing cookies or revoking session", async () => {
    await registerAndVerify();
    const session = await loginSession();

    const badCsrfRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${session.refreshToken}`,
        `XSRF-TOKEN=${session.csrfToken}`,
      ])
      .set("X-CSRF-Token", "wrong-csrf-token-value-1234")
      .expect(403);
    expect((badCsrfRes.body as ErrorResponseBody).error.code).toBe(
      "CSRF_TOKEN_INVALID",
    );
    expect(badCsrfRes.headers["set-cookie"]).toBeUndefined();
    expect(familiesByUserId.get(session.userId)?.size).toBe(1);

    const badOriginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "https://evil.example.com")
      .set("Cookie", [
        `refreshToken=${session.refreshToken}`,
        `XSRF-TOKEN=${session.csrfToken}`,
      ])
      .set("X-CSRF-Token", session.csrfToken)
      .expect(403);
    expect((badOriginRes.body as ErrorResponseBody).error.code).toBe(
      "CSRF_TOKEN_INVALID",
    );
    expect(badOriginRes.headers["set-cookie"]).toBeUndefined();
    expect(familiesByUserId.get(session.userId)?.size).toBe(1);
  });

  it("returns 500 without clearing cookies or leaking secrets when Redis revocation fails", async () => {
    await registerAndVerify();
    const session = await loginSession();

    authSessionStore.revokeRefreshSessionFamily.mockRejectedValueOnce(
      new Error("Redis connection failed"),
    );

    const failRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", trustedOrigin)
      .set("Cookie", [
        `refreshToken=${session.refreshToken}`,
        `XSRF-TOKEN=${session.csrfToken}`,
      ])
      .set("X-CSRF-Token", session.csrfToken)
      .expect(500);

    expect((failRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(failRes.headers["set-cookie"]).toBeUndefined();
    const bodyText = JSON.stringify(failRes.body);
    expect(bodyText).not.toContain(session.refreshToken);
    expect(bodyText).not.toContain(testRefreshSecret);
  });
});
