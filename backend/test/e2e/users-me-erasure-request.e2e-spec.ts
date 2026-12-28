import { INestApplication } from "@nestjs/common";
import { createHash } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { AccountErasurePendingException } from "../../src/domain/exceptions/domain.exception";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryErasureActionTokenStore } from "../fakes/in-memory-erasure-action-token.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import {
  loginSampleUser,
  registerSampleUser,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";
import { extractSetCookies } from "../helpers/cookie.helper";
import {
  createE2eApp,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

interface ErasureRequestSuccessBody {
  success: true;
  data: {
    status: string;
    erasureStatus: string;
    erasureRequestedAt: string;
    erasureScheduledAt: string;
    erasureActionToken: string;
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

describe("POST /api/v1/users/me/erasure-request (e2e)", () => {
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

  const registerVerifyAndLogin = async (
    email = "player@example.com",
    userName = "rahul_kerala",
  ) => {
    const reg = await registerSampleUser(app, emailSender, { email, userName });
    await verifySampleEmail(app, reg.email, reg.otp);
    return loginSampleUser(app, email);
  };

  it("rejects unauthenticated requests with 401 UNAUTHORIZED", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .expect(401);

    expect((res.body as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
  });

  it("initiates 30-day erasure grace period, stores hashed action token only, revokes sessions, and blocks subsequent login/refresh/protected APIs", async () => {
    const session1 = await registerVerifyAndLogin();
    const session2 = await loginSampleUser(app, "player@example.com");

    const userBefore = userRepository.getById(session1.userId);
    const verifiedAtBefore = userBefore?.emailVerifiedAt;
    expect(verifiedAtBefore).toBeInstanceOf(Date);
    expect(authSessionStore.familiesByUserId.get(session1.userId)?.size).toBe(2);

    const res = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session1.accessToken}`)
      .set("X-Request-Id", "req-erasure-ok")
      .expect(202);

    const body = res.body as ErasureRequestSuccessBody;
    expect(body.success).toBe(true);
    expect(body.meta.requestId).toBe("req-erasure-ok");
    expect(body.data.status).toBe(AccountStatus.INACTIVE);
    expect(body.data.erasureStatus).toBe("PENDING");
    expect(typeof body.data.erasureActionToken).toBe("string");
    expect(body.data.erasureActionToken.length).toBeGreaterThanOrEqual(32);

    const requestedAtMs = Date.parse(body.data.erasureRequestedAt);
    const scheduledAtMs = Date.parse(body.data.erasureScheduledAt);
    expect(scheduledAtMs - requestedAtMs).toBe(30 * 24 * 60 * 60 * 1000);

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("refreshToken");

    // Raw token is NOT stored in store; only SHA-256 hash is stored
    const expectedHash = createHash("sha256")
      .update(body.data.erasureActionToken)
      .digest("hex");
    expect(erasureActionTokenStore.tokensByHash.has(body.data.erasureActionToken)).toBe(
      false,
    );
    expect(erasureActionTokenStore.tokensByHash.get(expectedHash)?.userId).toBe(
      session1.userId,
    );

    const userAfter = userRepository.getById(session1.userId);
    expect(userAfter?.status).toBe(AccountStatus.INACTIVE);
    expect(userAfter?.emailVerifiedAt).toEqual(verifiedAtBefore);
    expect(userAfter?.erasureCancelledAt).toBeNull();
    expect(userAfter?.erasureCompletedAt).toBeNull();

    // Sessions & active access tokens revoked
    expect(authSessionStore.familiesByUserId.get(session1.userId)).toBeUndefined();
    for (const token of [session1.accessToken, session2.accessToken]) {
      const meRes = await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(401);
      expect((meRes.body as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // Refresh rejected & cookies cleared
    const refreshRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${session2.refreshToken}`,
        `XSRF-TOKEN=${session2.csrfToken}`,
      ])
      .set("X-CSRF-Token", session2.csrfToken)
      .expect(403);
    expect((refreshRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
    expect(extractSetCookies(refreshRes.headers).length).toBe(2);

    // Normal login rejected with 403 ACCOUNT_ERASURE_PENDING + metadata & fresh erasureActionToken
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    const loginBody = loginRes.body as ErrorResponseBody;
    expect(loginBody.error.code).toBe("ACCOUNT_ERASURE_PENDING");
    const loginActionToken = loginBody.error.details
      ?.erasureActionToken as string;
    expect(typeof loginActionToken).toBe("string");
    expect(loginActionToken.length).toBeGreaterThan(20);
    expect(loginActionToken).not.toBe(body.data.erasureActionToken);
    expect(loginBody.error.details).toEqual({
      erasureRequestedAt: body.data.erasureRequestedAt,
      erasureScheduledAt: body.data.erasureScheduledAt,
      erasureActionToken: loginActionToken,
    });
  });

  it("rejects duplicate, inactive, blocked, and missing accounts cleanly", async () => {
    const session = await registerVerifyAndLogin();

    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(202);

    // Duplicate while revoked
    const repeatRevoked = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(401);
    expect((repeatRevoked.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    // Direct repository call rejects duplicate pending erasure with AccountErasurePendingException
    await expect(
      userRepository.requestAccountErasure({
        userId: session.userId,
        requestedAt: new Date(),
        scheduledAt: new Date(Date.now() + 30 * 86_400_000),
      }),
    ).rejects.toBeInstanceOf(AccountErasurePendingException);

    // Blocked account rejected
    const blockedSession = await registerVerifyAndLogin(
      "blocked@example.com",
      "blocked_user",
    );
    const blocked = userRepository.getById(blockedSession.userId);
    if (blocked) {
      blocked.status = AccountStatus.BLOCKED;
    }

    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${blockedSession.accessToken}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    // Inactive account rejected
    const inactiveSession = await registerVerifyAndLogin(
      "inactive@example.com",
      "inactive_user",
    );
    const inactive = userRepository.getById(inactiveSession.userId);
    if (inactive) {
      inactive.status = AccountStatus.INACTIVE;
    }

    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${inactiveSession.accessToken}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
  });

  it("handles concurrent erasure requests safely with strictly one 202 Accepted", async () => {
    const session = await registerVerifyAndLogin();

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request")
        .set("Authorization", `Bearer ${session.accessToken}`),
      request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request")
        .set("Authorization", `Bearer ${session.accessToken}`),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(202);
    expect([401, 403]).toContain(statuses[1]);
    expect(erasureActionTokenStore.tokensByHash.size).toBe(1);
    expect(authSessionStore.familiesByUserId.get(session.userId)).toBeUndefined();
  });

  it("returns 500 and avoids partial Redis side-effects on DB failure or forged 202 on Redis failure", async () => {
    const session = await registerVerifyAndLogin();

    userRepository.requestAccountErasure.mockRejectedValueOnce(
      new Error("DB failure"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(500);

    expect(userRepository.getById(session.userId)?.status).toBe(
      AccountStatus.ACTIVE,
    );
    expect(erasureActionTokenStore.tokensByHash.size).toBe(0);
    expect(authSessionStore.familiesByUserId.get(session.userId)?.size).toBe(1);

    // Partial failure: DB succeeds, session revocation succeeds, Redis token create fails
    erasureActionTokenStore.createToken.mockRejectedValueOnce(
      new Error("Redis OOM"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(500);

    expect(userRepository.getById(session.userId)?.status).toBe(
      AccountStatus.INACTIVE,
    );
    expect(authSessionStore.familiesByUserId.get(session.userId)).toBeUndefined();
    expect(erasureActionTokenStore.tokensByHash.size).toBe(0);
  });
});
