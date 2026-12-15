import {
  Controller,
  Get,
  INestApplication,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import type { Request } from "express";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import type { AuthenticatedUser } from "../src/application/dto/authenticated-user.dto";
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
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type IUserRepository,
  type SessionUserRecord,
} from "../src/domain/repositories/user.repository.interface";
import { JwtAuthGuard } from "../src/presentation/http/guards/jwt-auth.guard";

interface ProtectedRequest extends Request {
  user?: AuthenticatedUser;
}

@Controller("test-protected")
class ProtectedTestController {
  @Get("me")
  @UseGuards(JwtAuthGuard)
  getProtected(@Req() req: ProtectedRequest) {
    return {
      user: req.user,
    };
  }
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

describe("JwtAuthGuard & JwtStrategy (e2e)", () => {
  const testAccessSecret = "e2e-guard-access-secret-minimum-32-chars-long-1111";
  const testRefreshSecret =
    "e2e-guard-refresh-secret-minimum-32-chars-long-2222";
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const tokenId = "770e8400-e29b-41d4-a716-446655440000";
  const familyId = "660e8400-e29b-41d4-a716-446655440000";

  let app: INestApplication<App>;
  let currentUser: SessionUserRecord | null;
  let revokedUsers: Set<string>;
  let userRepository: jest.Mocked<IUserRepository>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;
  let jwtService: JwtService;

  beforeEach(async () => {
    jwtService = new JwtService();
    revokedUsers = new Set();
    currentUser = {
      userId,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
    };

    userRepository = {
      findById: jest.fn(),
      existsByEmail: jest.fn(),
      existsByUserName: jest.fn(),
      createPendingUserWithProfile: jest.fn(),
      findForVerificationByEmail: jest.fn(),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(async (id: string) =>
        Promise.resolve(
          currentUser && currentUser.userId === id ? currentUser : null,
        ),
      ),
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
      controllers: [ProtectedTestController],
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
        jti: tokenId,
        ...overrides,
      },
      { secret, expiresIn },
    );

  it("allows valid Bearer access JWT and attaches clean request.user using authoritative PostgreSQL role", async () => {
    if (currentUser) {
      currentUser.role = UserRole.ADMIN;
    }
    const token = await signAccessToken({ role: UserRole.USER });

    const res = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const body = res.body as { user: AuthenticatedUser };
    expect(body.user).toEqual({
      userId,
      email: "player@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
    });
    expect("passwordHash" in body.user).toBe(false);
  });

  it("rejects missing, malformed, wrong-signature, expired, missing-claim, and refresh tokens with 401 UNAUTHORIZED", async () => {
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    const badSigToken = await signAccessToken(
      {},
      "wrong-access-secret-minimum-32-characters-long-9999",
    );
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${badSigToken}`)
      .expect(401);

    const expiredToken = await signAccessToken({}, testAccessSecret, -10);
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const refreshToken = await jwtService.signAsync(
      { sub: userId, fid: familyId, jti: tokenId, type: "refresh" },
      { secret: testRefreshSecret, expiresIn: "15m" },
    );
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${refreshToken}`)
      .expect(401);

    const missingClaimsToken = await jwtService.signAsync(
      { sub: userId, role: UserRole.USER },
      { secret: testAccessSecret, expiresIn: "15m" },
    );
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${missingClaimsToken}`)
      .expect(401);
  });

  it("rejects immediately when auth:revoked_user:<userId> is set or PostgreSQL user is missing", async () => {
    const token = await signAccessToken();

    revokedUsers.add(userId);
    const revokedRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((revokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    revokedUsers.clear();
    currentUser = null;
    const missingUserRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((missingUserRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("enforces PostgreSQL account statuses BLOCKED, INACTIVE, and PENDING_VERIFICATION", async () => {
    const token = await signAccessToken();

    if (currentUser) currentUser.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    if (currentUser) currentUser.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    if (currentUser) {
      currentUser.status = AccountStatus.PENDING_VERIFICATION;
      currentUser.emailVerifiedAt = null;
    }
    const pendingRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((pendingRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_NOT_VERIFIED",
    );
  });

  it("fails closed with 500 without leaking secrets or tokens when Redis or PostgreSQL fails", async () => {
    const token = await signAccessToken();

    authSessionStore.isUserRevoked.mockRejectedValueOnce(
      new Error("Redis connection refused"),
    );
    const redisRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(500);
    expect((redisRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(JSON.stringify(redisRes.body)).not.toContain(token);
    expect(JSON.stringify(redisRes.body)).not.toContain(testAccessSecret);

    userRepository.findForSessionById.mockRejectedValueOnce(
      new Error("PostgreSQL connection terminated"),
    );
    const dbRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(500);
    expect((dbRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(JSON.stringify(dbRes.body)).not.toContain(token);
  });
});
