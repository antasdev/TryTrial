import {
  Controller,
  Get,
  INestApplication,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import request from "supertest";
import { App } from "supertest/types";
import type { AuthenticatedUser } from "../../src/application/dto/authenticated-user.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { JwtAuthGuard } from "../../src/presentation/http/guards/jwt-auth.guard";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import {
  signTestAccessToken,
  signTestRefreshToken,
} from "../helpers/auth-flow.helper";
import { createE2eApp, E2E_TEST_CONFIG } from "../helpers/create-e2e-app";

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
  const userId = DEFAULT_TEST_USER_ID;
  const tokenId = "770e8400-e29b-41d4-a716-446655440000";
  const familyId = "660e8400-e29b-41d4-a716-446655440000";

  let app: INestApplication<App>;
  let currentUser: InMemoryStoredUser;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;

  beforeEach(async () => {
    const ctx = await createE2eApp({
      extraControllers: [ProtectedTestController],
    });
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;

    currentUser = userRepository.seed(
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

  it("allows valid Bearer access JWT and attaches clean request.user using authoritative PostgreSQL role", async () => {
    currentUser.role = UserRole.ADMIN;
    const token = await signTestAccessToken({
      role: UserRole.USER,
      jti: tokenId,
    });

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

    const badSigToken = await signTestAccessToken(
      { jti: tokenId },
      "wrong-access-secret-minimum-32-characters-long-9999",
    );
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${badSigToken}`)
      .expect(401);

    const expiredToken = await signTestAccessToken(
      { jti: tokenId },
      E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
      -10,
    );
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const refreshToken = await signTestRefreshToken({
      fid: familyId,
      jti: tokenId,
    });
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${refreshToken}`)
      .expect(401);

    const missingClaimsToken = await signTestAccessToken({
      jti: undefined,
      role: UserRole.USER,
    });
    await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${missingClaimsToken}`)
      .expect(401);
  });

  it("rejects immediately when auth:revoked_user:<userId> is set or PostgreSQL user is missing", async () => {
    const token = await signTestAccessToken({ jti: tokenId });

    authSessionStore.forceRevokeUser(userId);
    const revokedRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((revokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    authSessionStore.clearUserRevocation(userId);
    userRepository.usersById.delete(userId);
    const missingUserRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((missingUserRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("enforces PostgreSQL account statuses BLOCKED, INACTIVE, and PENDING_VERIFICATION", async () => {
    const token = await signTestAccessToken({ jti: tokenId });

    currentUser.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    currentUser.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    currentUser.status = AccountStatus.PENDING_VERIFICATION;
    currentUser.emailVerifiedAt = null;
    const pendingRes = await request(app.getHttpServer())
      .get("/api/v1/test-protected/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((pendingRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_NOT_VERIFIED",
    );
  });

  it("fails closed with 500 without leaking secrets or tokens when Redis or PostgreSQL fails", async () => {
    const token = await signTestAccessToken({ jti: tokenId });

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
    expect(JSON.stringify(redisRes.body)).not.toContain(
      E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
    );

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
