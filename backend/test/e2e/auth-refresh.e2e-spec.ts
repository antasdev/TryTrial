import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHmac } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { registerVerifyAndLogin } from "../helpers/auth-flow.helper";
import { extractCookieValue, extractSetCookies } from "../helpers/cookie.helper";
import {
  createE2eApp,
  E2E_TEST_CONFIG,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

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

  it("rotates refresh + CSRF cookies, updates Redis hash, returns new access JWT, and prevents old token reuse", async () => {
    const {
      userId,
      refreshToken: t1,
      csrfToken: csrf1,
    } = await registerVerifyAndLogin(app, emailSender);

    const refreshRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [`refreshToken=${t1}`, `XSRF-TOKEN=${csrf1}`])
      .set("X-CSRF-Token", csrf1)
      .expect(200);

    expect(refreshRes.headers["access-control-allow-origin"]).toBe(
      E2E_TRUSTED_ORIGIN,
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
    }>(body.data.accessToken, { secret: E2E_TEST_CONFIG.JWT_ACCESS_SECRET });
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
    }>(t2, { secret: E2E_TEST_CONFIG.JWT_REFRESH_SECRET });
    const storedSession = authSessionStore.sessionsByKey.get(
      `auth:refresh:${userId}:${t2Payload.fid}`,
    );
    const expectedT2Hash = createHmac(
      "sha256",
      E2E_TEST_CONFIG.JWT_REFRESH_SECRET,
    )
      .update(t2)
      .digest("hex");
    expect(storedSession?.tokenHash).toBe(expectedT2Hash);

    // Valid follow-up rotation using t2 succeeds
    const refreshRes2 = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [`refreshToken=${t2}`, `XSRF-TOKEN=${csrf2}`])
      .set("X-CSRF-Token", csrf2)
      .expect(200);
    const cookies2 = extractSetCookies(refreshRes2.headers);
    const t3 = extractCookieValue(cookies2, "refreshToken");
    const csrf3 = extractCookieValue(cookies2, "XSRF-TOKEN");

    // Replaying t1 triggers reuse detection, revokes the entire family, and clears cookies
    const reuseRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
      authSessionStore.sessionsByKey.get(
        `auth:refresh:${userId}:${t2Payload.fid}`,
      )?.status,
    ).toBe("REVOKED");

    // Even t3 from the compromised family is now rejected
    const revokedFamilyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [`refreshToken=${t3}`, `XSRF-TOKEN=${csrf3}`])
      .set("X-CSRF-Token", csrf3)
      .expect(401);
    expect((revokedFamilyRes.body as ErrorResponseBody).error.code).toBe(
      "REFRESH_TOKEN_REUSE_DETECTED",
    );
  });

  it("allows only one winner under concurrent refresh requests with the same token", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin(
      app,
      emailSender,
    );

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", E2E_TRUSTED_ORIGIN)
        .set("Cookie", [
          `refreshToken=${refreshToken}`,
          `XSRF-TOKEN=${csrfToken}`,
        ])
        .set("X-CSRF-Token", csrfToken),
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", E2E_TRUSTED_ORIGIN)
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
    const { refreshToken, csrfToken } = await registerVerifyAndLogin(
      app,
      emailSender,
    );

    const csrfMismatchRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    const { refreshToken, csrfToken } = await registerVerifyAndLogin(
      app,
      emailSender,
    );

    const bodyTokenRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    const { userId, refreshToken, csrfToken } = await registerVerifyAndLogin(
      app,
      emailSender,
    );
    const user = userRepository.getByEmail("player@example.com");
    if (user) {
      user.status = AccountStatus.BLOCKED;
    }

    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${refreshToken}`,
        `XSRF-TOKEN=${csrfToken}`,
      ])
      .set("X-CSRF-Token", csrfToken)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
    expect(authSessionStore.revokedUsers.has(userId)).toBe(true);
    expect(authSessionStore.sessionsByKey.size).toBe(0);
    expect(extractSetCookies(blockedRes.headers).length).toBe(2);

    const {
      userId: inactiveUserId,
      refreshToken: tInactive,
      csrfToken: csrfInactive,
    } = await registerVerifyAndLogin(app, emailSender, {
      email: "inactive@example.com",
      userName: "inactive_user",
    });
    const inactiveUser = userRepository.getByEmail("inactive@example.com");
    if (inactiveUser) {
      inactiveUser.status = AccountStatus.INACTIVE;
    }

    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${tInactive}`,
        `XSRF-TOKEN=${csrfInactive}`,
      ])
      .set("X-CSRF-Token", csrfInactive)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
    expect(authSessionStore.revokedUsers.has(inactiveUserId)).toBe(true);
    expect(extractSetCookies(inactiveRes.headers).length).toBe(2);
  });

  it("returns 500 without clearing cookies or leaking secrets when Redis or PostgreSQL fails", async () => {
    const { refreshToken, csrfToken } = await registerVerifyAndLogin(
      app,
      emailSender,
    );

    authSessionStore.rotateRefreshSession.mockRejectedValueOnce(
      new Error("Redis ECONNREFUSED"),
    );
    const redisFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    expect(redisText).not.toContain(E2E_TEST_CONFIG.JWT_ACCESS_SECRET);
    expect(redisText).not.toContain(E2E_TEST_CONFIG.JWT_REFRESH_SECRET);
    expect(redisText).not.toContain(refreshToken);

    userRepository.findForSessionById.mockRejectedValueOnce(
      new Error("PostgreSQL connection terminated"),
    );
    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
