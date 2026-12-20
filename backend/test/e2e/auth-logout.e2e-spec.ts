import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import {
  loginSampleUser,
  registerSampleUser,
  signTestRefreshToken,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";
import { extractSetCookies } from "../helpers/cookie.helper";
import {
  createE2eApp,
  E2E_TEST_CONFIG,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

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
  let app: INestApplication<App>;
  let authSessionStore: InMemoryAuthSessionStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    authSessionStore = ctx.authSessionStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  const registerAndVerify = async (email = "player@example.com") => {
    const reg = await registerSampleUser(app, emailSender, { email });
    await verifySampleEmail(app, reg.email, reg.otp);
  };

  it("revokes only the active session family, clears auth cookies, and keeps other device sessions active", async () => {
    await registerAndVerify();
    const session1 = await loginSampleUser(app);
    const session2 = await loginSampleUser(app);

    expect(
      authSessionStore.familiesByUserId.get(session1.userId)?.size,
    ).toBe(2);

    const logoutRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${session2.refreshToken}`,
        `XSRF-TOKEN=${session2.csrfToken}`,
      ])
      .set("X-CSRF-Token", session2.csrfToken)
      .expect(200);
  });

  it("handles missing, invalid, expired, or body-supplied refresh tokens safely and clears cookies", async () => {
    await registerAndVerify();
    const session = await loginSampleUser(app);

    const csrfOnly = "valid-csrf-token-123456";
    // Missing refresh cookie (even if sent in JSON body) -> ignores body, clears cookies, returns loggedOut: true
    const missingCookieRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [`XSRF-TOKEN=${csrfOnly}`])
      .set("X-CSRF-Token", csrfOnly)
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    expect((missingCookieRes.body as LogoutSuccessBody).data).toEqual({
      loggedOut: true,
    });
    expect(extractSetCookies(missingCookieRes.headers).length).toBe(2);
    // Original session remains untouched because body token was ignored
    expect(authSessionStore.familiesByUserId.get(session.userId)?.size).toBe(
      1,
    );

    // Invalid refresh JWT
    const invalidJwtRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    const expiredJwt = await signTestRefreshToken(
      { sub: session.userId },
      E2E_TEST_CONFIG.JWT_REFRESH_SECRET,
      -10,
    );
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    const session = await loginSampleUser(app);

    const badCsrfRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    expect(authSessionStore.familiesByUserId.get(session.userId)?.size).toBe(
      1,
    );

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
    expect(authSessionStore.familiesByUserId.get(session.userId)?.size).toBe(
      1,
    );
  });

  it("returns 500 without clearing cookies or leaking secrets when Redis revocation fails", async () => {
    await registerAndVerify();
    const session = await loginSampleUser(app);

    authSessionStore.revokeRefreshSessionFamily.mockRejectedValueOnce(
      new Error("Redis connection failed"),
    );

    const failRes = await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", E2E_TRUSTED_ORIGIN)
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
    expect(bodyText).not.toContain(E2E_TEST_CONFIG.JWT_REFRESH_SECRET);
  });
});
