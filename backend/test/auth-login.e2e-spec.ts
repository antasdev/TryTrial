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
  type StoreRefreshSessionInput,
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

interface LoginSuccessBody {
  success: true;
  data: {
    accessToken: string;
    expiresInSeconds: number;
    user: {
      id: string;
      email: string;
      role: string;
      status: string;
      userName: string;
      displayName: string;
      hasPlayerProfile: boolean;
      activeClubMembership: null;
    };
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
    details?: Record<string, unknown>;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/auth/login (e2e)", () => {
  const testAccessSecret =
    "e2e-access-secret-key-minimum-32-characters-long-1111";
  const testRefreshSecret =
    "e2e-refresh-secret-key-minimum-32-characters-long-2222";

  let app: INestApplication<App>;
  let usersByEmail: Map<string, InMemoryUser>;
  let otpByUserId: Map<string, InMemoryOtpRecord>;
  let lockByUserId: Map<string, string>;
  let sentOtpsByEmail: Map<string, string>;
  let refreshSessionsByKey: Map<string, StoreRefreshSessionInput>;
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  beforeEach(async () => {
    usersByEmail = new Map();
    otpByUserId = new Map();
    lockByUserId = new Map();
    sentOtpsByEmail = new Map();
    refreshSessionsByKey = new Map();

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
          if (found.status !== AccountStatus.PENDING_VERIFICATION) {
            return Promise.resolve({
              status: "ALREADY_ACTIVE",
              user: {
                userId: found.userId,
                email: found.email,
                status: found.status,
                emailVerifiedAt: found.emailVerifiedAt,
              },
            });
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
          if (!record) {
            return Promise.resolve("MISSING");
          }
          if (record.consumed) {
            return Promise.resolve("CONSUMED");
          }
          if (record.expiresAt <= Date.now()) {
            return Promise.resolve("EXPIRED");
          }
          if (record.attempts >= record.maxAttempts || record.otpHash === "") {
            return Promise.resolve("LIMIT_EXCEEDED");
          }
          if (lockByUserId.has(input.userId)) {
            return Promise.resolve("IN_PROGRESS");
          }

          const a = Buffer.from(record.otpHash, "utf8");
          const b = Buffer.from(input.submittedOtpHash, "utf8");
          if (a.length !== b.length || !timingSafeEqual(a, b)) {
            record.attempts += 1;
            return Promise.resolve(
              record.attempts >= record.maxAttempts
                ? "ATTEMPT_LIMIT_REACHED"
                : "MISMATCH",
            );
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
      releaseOtpReservation: jest.fn(
        async (userId: string, lockToken: string) => {
          if (lockByUserId.get(userId) === lockToken) {
            lockByUserId.delete(userId);
          }
          return Promise.resolve();
        },
      ),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn(async (input) => {
        refreshSessionsByKey.set(
          `auth:refresh:${input.userId}:${input.familyId}`,
          input,
        );
        return Promise.resolve();
      }),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn(),
      isUserRevoked: jest.fn().mockResolvedValue(false),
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

  const registerUser = async (
    email = "player@example.com",
    userName = "rahul_kerala",
    password = "StrongPassword!123",
  ) => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password,
        userName,
        displayName: "Rahul Menon",
      })
      .expect(201);
  };

  const registerAndVerifyUser = async (
    email = "player@example.com",
    userName = "rahul_kerala",
    password = "StrongPassword!123",
  ) => {
    await registerUser(email, userName, password);
    const otp = sentOtpsByEmail.get(email);
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email, otp })
      .expect(200);
  };

  const extractSetCookies = (headers: Record<string, unknown>): string[] => {
    const raw = headers["set-cookie"];
    if (Array.isArray(raw)) {
      return raw.filter((item): item is string => typeof item === "string");
    }
    return typeof raw === "string" ? [raw] : [];
  };

  it("logs in an active verified user, sets HttpOnly refresh + CSRF cookies, stores hashed refresh session, and returns signed JWT", async () => {
    await registerAndVerifyUser();

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "  PLAYER@Example.COM ",
        password: "StrongPassword!123",
      })
      .expect(200);

    const body = response.body as LoginSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data.expiresInSeconds).toBe(900);
    expect(body.data.user).toEqual({
      id: body.data.user.id,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      hasPlayerProfile: false,
      activeClubMembership: null,
    });
    expect(typeof body.data.user.id).toBe("string");
    expect(body.data.user.id.length).toBeGreaterThan(0);
    expect("refreshToken" in body.data).toBe(false);
    expect("csrfToken" in body.data).toBe(false);

    const jwtVerifier = new JwtService();
    const accessPayload = await jwtVerifier.verifyAsync<{
      sub: string;
      role: string;
      jti: string;
    }>(body.data.accessToken, { secret: testAccessSecret });
    expect(accessPayload.sub).toBe(body.data.user.id);
    expect(accessPayload.role).toBe(UserRole.USER);
    expect(accessPayload.jti).toBeTruthy();

    const setCookies = extractSetCookies(response.headers);
    const refreshCookie = setCookies.find((c) => c.startsWith("refreshToken="));
    const csrfCookie = setCookies.find((c) => c.startsWith("XSRF-TOKEN="));

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("Path=/api/v1/auth");
    expect(refreshCookie).toContain("SameSite=Lax");
    expect(csrfCookie).toBeDefined();
    expect(csrfCookie).not.toContain("HttpOnly");
    expect(csrfCookie).toContain("Path=/");
    expect(csrfCookie).toContain("SameSite=Lax");

    const rawRefreshToken =
      refreshCookie?.split(";")[0]?.slice("refreshToken=".length) ?? "";
    expect(rawRefreshToken).toBeTruthy();

    const refreshPayload = await jwtVerifier.verifyAsync<{
      sub: string;
      fid: string;
      jti: string;
      type: string;
    }>(rawRefreshToken, { secret: testRefreshSecret });
    expect(refreshPayload.sub).toBe(body.data.user.id);
    expect(refreshPayload.type).toBe("refresh");

    const storedSession = refreshSessionsByKey.get(
      `auth:refresh:${body.data.user.id}:${refreshPayload.fid}`,
    );
    expect(storedSession).toBeDefined();
    const expectedHash = createHmac("sha256", testRefreshSecret)
      .update(rawRefreshToken)
      .digest("hex");
    expect(storedSession?.refreshTokenHash).toBe(expectedHash);
    expect(storedSession?.ttlSeconds).toBe(604800);
  });

  it("returns 401 INVALID_CREDENTIALS for wrong password and unknown email without setting cookies", async () => {
    await registerAndVerifyUser();

    const wrongPasswordRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "WrongPassword!999",
      })
      .expect(401);

    expect((wrongPasswordRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_CREDENTIALS",
    );
    expect(wrongPasswordRes.headers["set-cookie"]).toBeUndefined();

    const unknownEmailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "nobody@example.com",
        password: "StrongPassword!123",
      })
      .expect(401);

    expect((unknownEmailRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_CREDENTIALS",
    );
    expect(unknownEmailRes.headers["set-cookie"]).toBeUndefined();
    expect(refreshSessionsByKey.size).toBe(0);
  });

  it("enforces password check before returning 403 ACCOUNT_NOT_VERIFIED for pending users", async () => {
    await registerUser();

    const wrongPassRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "WrongPassword!999",
      })
      .expect(401);

    expect((wrongPassRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_CREDENTIALS",
    );

    const pendingRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);

    expect((pendingRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_NOT_VERIFIED",
    );
    expect(pendingRes.headers["set-cookie"]).toBeUndefined();
  });

  it("returns 403 ACCOUNT_SUSPENDED, ACCOUNT_INACTIVE, and ACCOUNT_ERASURE_PENDING after valid password check", async () => {
    await registerAndVerifyUser("blocked@example.com", "blocked_user");
    const blocked = usersByEmail.get("blocked@example.com");
    if (blocked) {
      blocked.status = AccountStatus.BLOCKED;
    }

    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "blocked@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
    expect(blockedRes.headers["set-cookie"]).toBeUndefined();

    await registerAndVerifyUser("inactive@example.com", "inactive_user");
    const inactive = usersByEmail.get("inactive@example.com");
    if (inactive) {
      inactive.status = AccountStatus.INACTIVE;
    }

    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
    expect(inactiveRes.headers["set-cookie"]).toBeUndefined();

    const requestedAt = new Date(Date.now() - 24 * 3600 * 1000);
    const scheduledAt = new Date(Date.now() + 29 * 24 * 3600 * 1000);
    if (inactive) {
      inactive.erasureRequestedAt = requestedAt;
      inactive.erasureScheduledAt = scheduledAt;
      inactive.erasureCompletedAt = null;
    }

    const erasureRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    const erasureBody = erasureRes.body as ErrorResponseBody;
    expect(erasureBody.error.code).toBe("ACCOUNT_ERASURE_PENDING");
    expect(erasureBody.error.details).toEqual({
      erasureRequestedAt: requestedAt.toISOString(),
      erasureScheduledAt: scheduledAt.toISOString(),
    });
    expect(erasureRes.headers["set-cookie"]).toBeUndefined();
  });

  it("returns 400 VALIDATION_ERROR for malformed email, empty password, or unexpected fields", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "not-an-email",
        password: "",
        extraField: "unexpected",
      })
      .expect(400);

    expect((res.body as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("returns 500 without setting cookies or leaking secrets when Redis session storage or database fails", async () => {
    await registerAndVerifyUser();
    authSessionStore.storeRefreshSession.mockRejectedValueOnce(
      new Error("Redis connection refused"),
    );

    const redisFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "StrongPassword!123",
      })
      .expect(500);

    expect((redisFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(redisFailRes.headers["set-cookie"]).toBeUndefined();
    const redisBodyText = JSON.stringify(redisFailRes.body);
    expect(redisBodyText).not.toContain(testAccessSecret);
    expect(redisBodyText).not.toContain(testRefreshSecret);
    expect(redisBodyText).not.toContain("StrongPassword!123");

    userRepository.findForLoginByEmail.mockRejectedValueOnce(
      new Error("PostgreSQL timeout"),
    );
    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "StrongPassword!123",
      })
      .expect(500);

    expect((dbFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(dbFailRes.headers["set-cookie"]).toBeUndefined();
  });
});
