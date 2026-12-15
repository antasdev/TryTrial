import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
} from "../src/application/interfaces/auth-session-store.interface";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
} from "../src/application/interfaces/verification-store.interface";
import type { UserEntity } from "../src/domain/entities/user.entity";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";
import type { CurrentUserResponseDto } from "../src/presentation/http/mappers/user-response.mapper";

interface MeSuccessBody {
  success: true;
  data: CurrentUserResponseDto;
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

describe("GET /api/v1/auth/me (e2e)", () => {
  const testAccessSecret = "e2e-me-access-secret-minimum-32-chars-long-1111";
  const testRefreshSecret = "e2e-me-refresh-secret-minimum-32-chars-long-2222";
  const userId = "550e8400-e29b-41d4-a716-446655440000";

  let app: INestApplication<App>;
  let storedUser: (UserEntity & { passwordHash?: string | null }) | null;
  let revokedUsers: Set<string>;
  let userRepository: jest.Mocked<IUserRepository>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;
  let jwtService: JwtService;

  beforeEach(async () => {
    jwtService = new JwtService();
    revokedUsers = new Set();

    const createdAt = new Date("2026-12-10T08:00:00.000Z");
    const updatedAt = new Date("2026-12-14T09:30:00.000Z");

    storedUser = {
      id: userId,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      blockedAt: new Date("2026-12-09T00:00:00.000Z"),
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
      createdAt,
      updatedAt,
      profile: {
        id: "profile-uuid-1",
        userId,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: "+919876543210",
        dateOfBirth: new Date("2001-05-14T00:00:00.000Z"),
        profileImage: "https://cdn.example.com/public/profiles/uuid.webp",
        bio: "Midfielder",
        location: "Kochi, Kerala",
        showOnlineStatus: true,
        lastSeenAt: new Date("2026-12-14T09:25:00.000Z"),
        createdAt,
        updatedAt,
      },
    };

    userRepository = {
      findById: jest.fn(async (id: string) => {
        if (!storedUser || storedUser.id !== id) {
          return Promise.resolve(null);
        }
        return Promise.resolve(storedUser);
      }),
      existsByEmail: jest.fn(),
      existsByUserName: jest.fn(),
      createPendingUserWithProfile: jest.fn(),
      findForVerificationByEmail: jest.fn(),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(async (id: string) => {
        if (!storedUser || storedUser.id !== id) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          userId: storedUser.id,
          email: storedUser.email,
          role: storedUser.role,
          status: storedUser.status,
          emailVerifiedAt: storedUser.emailVerifiedAt,
        });
      }),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn(),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn(),
      isUserRevoked: jest.fn(async (id: string) =>
        Promise.resolve(revokedUsers.has(id)),
      ),
    };

    verificationStore = {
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
            FRONTEND_ORIGIN: "http://localhost:5173",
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

  const signAccessToken = (
    overrides: Record<string, unknown> = {},
    secret = testAccessSecret,
    expiresIn: number | "15m" = "15m",
  ) =>
    jwtService.signAsync(
      {
        sub: userId,
        role: UserRole.USER,
        jti: randomUUID(),
        ...overrides,
      },
      { secret, expiresIn },
    );

  it("returns the current authenticated user with profile using authoritative DB role and excludes sensitive fields", async () => {
    if (storedUser) {
      storedUser.role = UserRole.ADMIN;
      storedUser.passwordHash = "$argon2id$must-never-leak";
    }
    const token = await signAccessToken({ role: UserRole.USER });

    const res = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const body = res.body as MeSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      id: userId,
      email: "player@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-10T08:05:00.000Z",
      profile: {
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        profileImageUrl: "https://cdn.example.com/public/profiles/uuid.webp",
        location: "Kochi, Kerala",
        showOnlineStatus: true,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("blockedAt");
    expect(serialized).not.toContain("erasureRequestedAt");
    expect(serialized).not.toContain("phoneNo");
    expect(serialized).not.toContain("dateOfBirth");
    expect(serialized).not.toContain("lastSeenAt");
    expect(serialized).not.toContain("refreshToken");
    expect(serialized).not.toContain("otp");
  });

  it("handles users without optional profile safely", async () => {
    if (storedUser) {
      storedUser.profile = null;
    }
    const token = await signAccessToken();

    const res = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect((res.body as MeSuccessBody).data.profile).toBeNull();
  });

  it("rejects missing Authorization header, invalid access token, expired token, and revoked user with 401 UNAUTHORIZED", async () => {
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    const invalidSigToken = await signAccessToken(
      {},
      "wrong-access-secret-minimum-32-chars-long-9999",
    );
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${invalidSigToken}`)
      .expect(401);

    const expiredToken = await signAccessToken({}, testAccessSecret, -10);
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const validToken = await signAccessToken();
    revokedUsers.add(userId);
    const revokedRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${validToken}`)
      .expect(401);
    expect((revokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("rejects blocked, inactive, and missing users cleanly", async () => {
    const token = await signAccessToken();

    if (storedUser) storedUser.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    if (storedUser) storedUser.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    storedUser = null;
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("returns 500 without leaking secrets when findById fails", async () => {
    const token = await signAccessToken();
    userRepository.findById.mockRejectedValueOnce(
      new Error("PostgreSQL read timeout"),
    );

    const failRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(500);

    expect((failRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(JSON.stringify(failRes.body)).not.toContain(token);
    expect(JSON.stringify(failRes.body)).not.toContain(testAccessSecret);
  });
});
