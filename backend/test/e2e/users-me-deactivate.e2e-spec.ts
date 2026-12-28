import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import {
  AccountErasurePendingException,
} from "../../src/domain/exceptions/domain.exception";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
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

interface DeactivateSuccessBody {
  success: true;
  data: {
    status: string;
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

describe("POST /api/v1/users/me/deactivate (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;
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
      .post("/api/v1/users/me/deactivate")
      .expect(401);

    const body = res.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("deactivates active user, preserves audit fields, revokes all sessions & access tokens, and blocks subsequent login/refresh/protected calls", async () => {
    const session1 = await registerVerifyAndLogin();
    const session2 = await loginSampleUser(app, "player@example.com");

    const userBefore = userRepository.getById(session1.userId);
    const verifiedAtBefore = userBefore?.emailVerifiedAt;
    expect(verifiedAtBefore).toBeInstanceOf(Date);
    expect(authSessionStore.familiesByUserId.get(session1.userId)?.size).toBe(2);

    const res = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${session1.accessToken}`)
      .set("X-Request-Id", "req-deactivate-ok")
      .expect(200);

    const body = res.body as DeactivateSuccessBody;
    expect(body.success).toBe(true);
    expect(body.meta.requestId).toBe("req-deactivate-ok");
    expect(body.data).toEqual({ status: AccountStatus.INACTIVE });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("refreshToken");

    const userAfter = userRepository.getById(session1.userId);
    expect(userAfter?.status).toBe(AccountStatus.INACTIVE);
    expect(userAfter?.emailVerifiedAt).toEqual(verifiedAtBefore);

    // All refresh sessions deleted & revocation watermark set
    expect(authSessionStore.familiesByUserId.get(session1.userId)).toBeUndefined();
    expect(
      authSessionStore.revokedBeforeByUser.get(session1.userId),
    ).toBeDefined();

    // Existing access tokens across all sessions fail immediately (401 UNAUTHORIZED)
    for (const token of [session1.accessToken, session2.accessToken]) {
      const meRes = await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(401);
      expect((meRes.body as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");

      const profileRes = await request(app.getHttpServer())
        .get("/api/v1/users/me/profile")
        .set("Authorization", `Bearer ${token}`)
        .expect(401);
      expect((profileRes.body as ErrorResponseBody).error.code).toBe(
        "UNAUTHORIZED",
      );
    }

    // Refresh fails with 403 ACCOUNT_INACTIVE and clears cookies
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

    // Subsequent login is blocked with 403 ACCOUNT_INACTIVE
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "player@example.com",
        password: "StrongPassword!123",
      })
      .expect(403);
    expect((loginRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
  });

  it("rejects repeated deactivation with 401 while revoked or 403 ACCOUNT_INACTIVE against PostgreSQL state", async () => {
    const session = await registerVerifyAndLogin();

    await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(200);

    // While revocation watermark is active in Redis
    const repeatRevokedRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(401);
    expect((repeatRevokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    // Once revocation watermark TTL expires, PostgreSQL INACTIVE state still rejects with 403
    authSessionStore.clearUserRevocation(session.userId);
    const repeatInactiveRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(403);
    expect((repeatInactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
  });

  it("rejects blocked accounts and pending-erasure accounts cleanly", async () => {
    const blockedSession = await registerVerifyAndLogin(
      "blocked@example.com",
      "blocked_user",
    );
    const blockedUser = userRepository.getById(blockedSession.userId);
    if (blockedUser) {
      blockedUser.status = AccountStatus.BLOCKED;
    }

    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${blockedSession.accessToken}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    const erasureSession = await registerVerifyAndLogin(
      "erasure@example.com",
      "erasure_user",
    );
    const erasureUser = userRepository.getById(erasureSession.userId);
    const requestedAt = new Date("2026-12-20T00:00:00.000Z");
    const scheduledAt = new Date("2027-01-19T00:00:00.000Z");
    if (erasureUser) {
      erasureUser.status = AccountStatus.INACTIVE;
      erasureUser.erasureRequestedAt = requestedAt;
      erasureUser.erasureScheduledAt = scheduledAt;
      erasureUser.erasureCompletedAt = null;
    }

    const erasureRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${erasureSession.accessToken}`)
      .expect(403);
    expect((erasureRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    // Direct repository lifecycle check also preserves ACCOUNT_ERASURE_PENDING distinction
    await expect(
      userRepository.deactivateOwnAccount(erasureSession.userId),
    ).rejects.toBeInstanceOf(AccountErasurePendingException);
  });

  it("handles concurrent deactivation requests safely with exactly one 200 OK", async () => {
    const session = await registerVerifyAndLogin();

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/users/me/deactivate")
        .set("Authorization", `Bearer ${session.accessToken}`),
      request(app.getHttpServer())
        .post("/api/v1/users/me/deactivate")
        .set("Authorization", `Bearer ${session.accessToken}`),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([401, 403]).toContain(statuses[1]);
    expect(userRepository.getById(session.userId)?.status).toBe(
      AccountStatus.INACTIVE,
    );
    expect(authSessionStore.familiesByUserId.get(session.userId)).toBeUndefined();
  });

  it("returns 500 and preserves active sessions when database fails during deactivation", async () => {
    const session = await registerVerifyAndLogin();

    userRepository.deactivateOwnAccount.mockRejectedValueOnce(
      new Error("PostgreSQL transient failure"),
    );

    const res = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(500);

    const body = res.body as ErrorResponseBody;
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(JSON.stringify(body)).not.toContain("PostgreSQL transient failure");

    expect(userRepository.getById(session.userId)?.status).toBe(
      AccountStatus.ACTIVE,
    );
    expect(authSessionStore.familiesByUserId.get(session.userId)?.size).toBe(1);
    expect(
      authSessionStore.revokedBeforeByUser.get(session.userId),
    ).toBeUndefined();

    // Token still authenticates normally
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(200);
  });
});
