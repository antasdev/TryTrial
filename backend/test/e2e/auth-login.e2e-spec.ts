import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHash, createHmac } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { ERASURE_ACTION_TOKEN_TTL_SECONDS } from "../../src/application/interfaces/erasure-action-token-store.interface";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryErasureActionTokenStore } from "../fakes/in-memory-erasure-action-token.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import {
  registerSampleUser,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";
import { extractCookieValue, extractSetCookies } from "../helpers/cookie.helper";
import { createE2eApp, E2E_TEST_CONFIG } from "../helpers/create-e2e-app";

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
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;
  let erasureActionTokenStore: InMemoryErasureActionTokenStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;
    erasureActionTokenStore = ctx.erasureActionTokenStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  const registerAndVerifyUser = async (
    email = "player@example.com",
    userName = "rahul_kerala",
  ) => {
    const reg = await registerSampleUser(app, emailSender, { email, userName });
    await verifySampleEmail(app, reg.email, reg.otp);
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
    }>(body.data.accessToken, { secret: E2E_TEST_CONFIG.JWT_ACCESS_SECRET });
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

    const rawRefreshToken = extractCookieValue(setCookies, "refreshToken");
    expect(rawRefreshToken).toBeTruthy();

    const refreshPayload = await jwtVerifier.verifyAsync<{
      sub: string;
      fid: string;
      jti: string;
      type: string;
    }>(rawRefreshToken, { secret: E2E_TEST_CONFIG.JWT_REFRESH_SECRET });
    expect(refreshPayload.sub).toBe(body.data.user.id);
    expect(refreshPayload.type).toBe("refresh");

    const storedSession = authSessionStore.sessionsByKey.get(
      `auth:refresh:${body.data.user.id}:${refreshPayload.fid}`,
    );
    expect(storedSession).toBeDefined();
    const expectedHash = createHmac(
      "sha256",
      E2E_TEST_CONFIG.JWT_REFRESH_SECRET,
    )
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
    expect(authSessionStore.sessionsByKey.size).toBe(0);
  });

  it("enforces password check before returning 403 ACCOUNT_NOT_VERIFIED for pending users", async () => {
    await registerSampleUser(app, emailSender);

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
    const blocked = userRepository.getByEmail("blocked@example.com");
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
    const inactive = userRepository.getByEmail("inactive@example.com");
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

    const wrongPendingPassRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "WrongPassword!999",
      })
      .expect(401);
    expect((wrongPendingPassRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_CREDENTIALS",
    );
    expect(erasureActionTokenStore.tokensByHash.size).toBe(0);

    const erasureRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    const erasureBody = erasureRes.body as ErrorResponseBody;
    expect(erasureBody.error.code).toBe("ACCOUNT_ERASURE_PENDING");
    const issuedActionToken = erasureBody.error.details
      ?.erasureActionToken as string;
    expect(typeof issuedActionToken).toBe("string");
    expect(issuedActionToken.length).toBeGreaterThan(20);
    expect(erasureBody.error.details).toEqual({
      erasureRequestedAt: requestedAt.toISOString(),
      erasureScheduledAt: scheduledAt.toISOString(),
      erasureActionToken: issuedActionToken,
    });
    expect(erasureRes.headers["set-cookie"]).toBeUndefined();
    expect(erasureActionTokenStore.tokensByHash.has(issuedActionToken)).toBe(
      false,
    );
    const expectedTokenHash = createHash("sha256")
      .update(issuedActionToken)
      .digest("hex");
    const storedTokenRecord =
      erasureActionTokenStore.tokensByHash.get(expectedTokenHash);
    expect(storedTokenRecord).toBeDefined();
    expect(storedTokenRecord?.userId).toBe(inactive!.id);
    expect(typeof storedTokenRecord?.issuedAtMs).toBe("number");
    expect(typeof storedTokenRecord?.expiresAtMs).toBe("number");
    expect(erasureActionTokenStore.createToken).toHaveBeenCalledWith({
      userId: inactive!.id,
      tokenHash: expectedTokenHash,
      ttlSeconds: ERASURE_ACTION_TOKEN_TTL_SECONDS,
    });

    const statusRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: issuedActionToken })
      .expect(200);
    const statusBody = statusRes.body as {
      data: {
        erasureStatus: string;
        erasureRequestedAt: string;
        erasureScheduledAt: string;
        erasureCancelledAt: string | null;
        erasureCompletedAt: string | null;
      };
    };
    expect(statusBody.data).toEqual({
      erasureStatus: "PENDING",
      erasureRequestedAt: requestedAt.toISOString(),
      erasureScheduledAt: scheduledAt.toISOString(),
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });

    const secondErasureRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    const secondActionToken = (secondErasureRes.body as ErrorResponseBody)
      .error.details?.erasureActionToken as string;
    expect(secondActionToken).toBeTruthy();
    expect(secondActionToken).not.toBe(issuedActionToken);

    const cancelRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: secondActionToken })
      .expect(200);
    const cancelBody = cancelRes.body as {
      data: {
        erasureStatus: string;
        accountStatus: AccountStatus;
      };
    };
    expect(cancelBody.data.erasureStatus).toBe("CANCELLED");
    expect(cancelBody.data.accountStatus).toBe(AccountStatus.ACTIVE);

    const reactivatedLoginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "inactive@example.com",
        password: "StrongPassword!123",
      })
      .expect(200);
    expect((reactivatedLoginRes.body as LoginSuccessBody).data.accessToken).toBeTruthy();
  });

  it("returns 500 without returning an unstored erasureActionToken if Redis fails during pending-erasure login", async () => {
    await registerAndVerifyUser("erasurefail@example.com", "erasure_fail_user");
    const target = [...userRepository.usersById.values()].find(
      (u) => u.email === "erasurefail@example.com",
    );
    target!.status = AccountStatus.INACTIVE;
    target!.erasureRequestedAt = new Date(Date.now() - 24 * 3600 * 1000);
    target!.erasureScheduledAt = new Date(Date.now() + 29 * 24 * 3600 * 1000);
    target!.erasureCompletedAt = null;

    erasureActionTokenStore.createToken.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );

    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "erasurefail@example.com",
        password: "StrongPassword!123",
      })
      .expect(500);

    const body = res.body as ErrorResponseBody;
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.details).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();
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
    expect(redisBodyText).not.toContain(E2E_TEST_CONFIG.JWT_ACCESS_SECRET);
    expect(redisBodyText).not.toContain(E2E_TEST_CONFIG.JWT_REFRESH_SECRET);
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
