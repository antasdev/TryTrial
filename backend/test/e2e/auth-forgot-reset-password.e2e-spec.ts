import { INestApplication } from "@nestjs/common";
import { createHash } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  buildStoredUser,
  DEFAULT_TEST_PASSWORD,
  DEFAULT_TEST_USER_ID,
  hashTestPassword,
} from "../factories/user.factory";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryPasswordResetStore } from "../fakes/in-memory-password-reset.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { extractCookieValue, extractSetCookies } from "../helpers/cookie.helper";
import {
  createE2eApp,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

interface ForgotSuccessBody {
  success: true;
  data: { requested: boolean; message: string };
}

interface ResetSuccessBody {
  success: true;
  data: { passwordReset: boolean; message: string };
}

interface LoginSuccessBody {
  success: true;
  data: { accessToken: string };
}

interface ErrorResponseBody {
  success: false;
  error: { code: string; message: string };
}

describe("POST /api/v1/auth/forgot-password & reset-password (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let passwordResetStore: InMemoryPasswordResetStore;
  let authSessionStore: InMemoryAuthSessionStore;
  let emailSender: FakeEmailSender;

  const activeUserId = DEFAULT_TEST_USER_ID;
  const activeEmail = "rahul@example.com";
  const initialPassword = DEFAULT_TEST_PASSWORD;
  const updatedPassword = "NewStrongPassword!456";

  const extractTokenFromUrl = (url: string): string => {
    const parsed = new URL(url);
    expect(parsed.search).toBe("");
    const fragment = parsed.hash.startsWith("#")
      ? parsed.hash.slice(1)
      : parsed.hash;
    return new URLSearchParams(fragment).get("token") ?? "";
  };

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    passwordResetStore = ctx.passwordResetStore;
    authSessionStore = ctx.authSessionStore;
    emailSender = ctx.emailSender;

    const initialHash = await hashTestPassword(initialPassword);

    userRepository.seed(
      buildStoredUser({
        id: activeUserId,
        email: activeEmail,
        passwordHash: initialHash,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
    userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440001",
        email: "pending@example.com",
        passwordHash: initialHash,
        userName: "pending_user",
        displayName: "Pending User",
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("returns identical generic 200 responses for known, unknown, unverified, and SMTP-failing forgot-password requests", async () => {
    const knownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "unknown@example.com" })
      .expect(200);

    const pendingRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "pending@example.com" })
      .expect(200);

    expect((knownRes.body as ForgotSuccessBody).data).toEqual(
      (unknownRes.body as ForgotSuccessBody).data,
    );
    expect((knownRes.body as ForgotSuccessBody).data).toEqual(
      (pendingRes.body as ForgotSuccessBody).data,
    );
    expect(emailSender.getResetUrls(activeEmail)).toHaveLength(1);
    expect(
      emailSender.sentResetUrlsByEmail.get("unknown@example.com"),
    ).toBeUndefined();
    expect(
      emailSender.sentResetUrlsByEmail.get("pending@example.com"),
    ).toBeUndefined();

    // Cooldown enforced identically for unknown emails
    const cooldownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "unknown@example.com" })
      .expect(429);
    expect((cooldownRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_COOLDOWN",
    );
  });

  it("preserves cooldown after SMTP failure so unknown and registered emails behave identically", async () => {
    emailSender.sendPasswordReset
      .mockRejectedValueOnce(new Error("SMTP unavailable"))
      .mockRejectedValueOnce(new Error("SMTP unavailable"));

    const smtpFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);
    expect((smtpFailRes.body as ForgotSuccessBody).data).toEqual({
      requested: true,
      message:
        "If an account with that email exists, password reset instructions have been sent.",
    });
    expect(passwordResetStore.resetTokensByHash.size).toBe(0);

    // Cooldown remains active identically to unknown emails (no enumeration leak)
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(429);
    expect((retryRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_COOLDOWN",
    );
  });

  it("completes reset-password, revokes pre-reset access/refresh sessions, immediately allows new-password login + GET /auth/me, and prevents token reuse", async () => {
    // 1. User logs in to create an active session (access token + refresh family)
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: initialPassword })
      .expect(200);

    const oldAccessToken = (loginRes.body as LoginSuccessBody).data.accessToken;
    const setCookies = extractSetCookies(loginRes.headers);
    expect(authSessionStore.familiesByUserId.get(activeUserId)?.size).toBe(1);

    // Confirm old access token works before reset
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldAccessToken}`)
      .expect(200);

    // 2. Request password reset (URL uses #token= fragment)
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const resetUrl = emailSender.getResetUrls(activeEmail)[0] ?? "";
    expect(resetUrl).toContain("/reset-password#token=");
    const rawToken = extractTokenFromUrl(resetUrl);
    expect(rawToken.length).toBeGreaterThanOrEqual(16);

    // Raw token must never be stored in Redis directly
    const rawSha = createHash("sha256").update(rawToken).digest("hex");
    expect(passwordResetStore.resetTokensByHash.has(rawSha)).toBe(true);
    expect(passwordResetStore.resetTokensByHash.has(rawToken)).toBe(false);

    // 3. Reject weak password
    const weakRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "weak" })
      .expect(400);
    expect((weakRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // 4. Reset password succeeds
    const resetRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: updatedPassword })
      .expect(200);
    expect((resetRes.body as ResetSuccessBody).data.passwordReset).toBe(true);
    expect(resetRes.headers["set-cookie"]).toBeUndefined(); // Does NOT auto-login

    // 5. All refresh sessions & existing access tokens are immediately revoked
    expect(authSessionStore.familiesByUserId.get(activeUserId)).toBeUndefined();
    expect(
      authSessionStore.revokedBeforeByUser.get(activeUserId),
    ).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldAccessToken}`)
      .expect(401);

    const csrfCookie = extractCookieValue(setCookies, "XSRF-TOKEN");

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set(
        "Cookie",
        setCookies.map((c) => c.split(";")[0]),
      )
      .set("X-CSRF-Token", csrfCookie)
      .expect(401);

    // 6. Token cannot be reused
    const reuseRes = await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "AnotherPassword!789" })
      .expect(400);
    expect((reuseRes.body as ErrorResponseBody).error.code).toBe(
      "PASSWORD_RESET_TOKEN_INVALID",
    );

    // 7. Old password fails; new password logs in AND immediately accesses /auth/me
    await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: initialPassword })
      .expect(401);

    const newLoginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: updatedPassword })
      .expect(200);
    const newAccessToken = (newLoginRes.body as LoginSuccessBody).data
      .accessToken;

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${newAccessToken}`)
      .expect(200);
  });

  it("prevents concurrent old-password login during password reset from creating a surviving session", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken = extractTokenFromUrl(
      emailSender.getResetUrls(activeEmail)[0] ?? "",
    );

    // Simulate slow DB read / Argon2 verification on concurrent old-password login
    const originalFindForLogin = userRepository.findForLoginByEmail;
    userRepository.findForLoginByEmail.mockImplementationOnce(async (email) => {
      const record = await originalFindForLogin(email);
      await new Promise((resolve) => setTimeout(resolve, 40));
      return record;
    });

    const [concurrentLoginRes, resetRes] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .send({ email: activeEmail, password: initialPassword }),
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: updatedPassword }),
    ]);

    expect(resetRes.status).toBe(200);

    // Either the concurrent old-password login failed (401) or if it finished
    // before post-commit revocation, its issued tokens and session family were revoked.
    if (concurrentLoginRes.status === 200) {
      const leakedAccessToken = (concurrentLoginRes.body as LoginSuccessBody)
        .data.accessToken;
      await request(app.getHttpServer())
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${leakedAccessToken}`)
        .expect(401);
      expect(
        authSessionStore.familiesByUserId.get(activeUserId),
      ).toBeUndefined();
    } else {
      expect(concurrentLoginRes.status).toBe(401);
    }

    // Legitimate new-password login still works immediately afterwards
    const postResetLogin = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: activeEmail, password: updatedPassword })
      .expect(200);
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set(
        "Authorization",
        `Bearer ${(postResetLogin.body as LoginSuccessBody).data.accessToken}`,
      )
      .expect(200);
  });

  it("handles concurrent reset attempts, DB failure preservation, and post-DB Redis consumption failure safely", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken = extractTokenFromUrl(
      emailSender.getResetUrls(activeEmail)[0] ?? "",
    );

    // 1. DB failure before updating password preserves valid token for retry
    userRepository.updatePasswordHash.mockRejectedValueOnce(
      new Error("Temporary DB failure"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: updatedPassword })
      .expect(500);

    // 2. Concurrent requests with preserved valid token: only one succeeds
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: updatedPassword }),
      request(app.getHttpServer())
        .post("/api/v1/auth/reset-password")
        .send({ token: rawToken, newPassword: "OtherPassword!999" }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    // 3. New token where Redis consume fails AFTER DB update: returns 503 and token remains non-reusable
    passwordResetStore.cooldownEmails.clear();
    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: activeEmail })
      .expect(200);

    const rawToken2 = extractTokenFromUrl(
      emailSender.getResetUrls(activeEmail)[1] ?? "",
    );

    passwordResetStore.consumeResetToken.mockRejectedValue(
      new Error("Redis outage"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken2, newPassword: "ThirdPassword!111" })
      .expect(503);

    // Attempting to reuse rawToken2 must still fail (COMMITTING state never reverts to PENDING)
    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken2, newPassword: "FourthPassword!222" })
      .expect(400);
  });
});
