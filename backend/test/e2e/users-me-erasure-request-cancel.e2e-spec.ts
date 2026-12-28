import { INestApplication } from "@nestjs/common";
import { createHash } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryErasureActionTokenStore } from "../fakes/in-memory-erasure-action-token.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import {
  loginSampleUser,
  registerSampleUser,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ErasureCancelResponseBody {
  success: true;
  data: {
    erasureStatus: string;
    erasureCancelledAt: string;
    accountStatus: string;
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
    details?: unknown[];
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/users/me/erasure-request/cancel (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let erasureActionTokenStore: InMemoryErasureActionTokenStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    erasureActionTokenStore = ctx.erasureActionTokenStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  const registerVerifyLoginAndRequestErasure = async (
    email = "player@example.com",
    userName = "rahul_kerala",
  ) => {
    const reg = await registerSampleUser(app, emailSender, { email, userName });
    await verifySampleEmail(app, reg.email, reg.otp);
    const session = await loginSampleUser(app, email);

    const erasureRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .expect(202);

    const erasureBody = erasureRes.body as {
      data: {
        erasureRequestedAt: string;
        erasureScheduledAt: string;
        erasureActionToken: string;
      };
    };

    return {
      userId: session.userId,
      email,
      userName,
      preErasureAccessToken: session.accessToken,
      ...erasureBody.data,
    };
  };

  it("cancels pending erasure, restores ACTIVE, consumes token, keeps pre-erasure JWT revoked, and allows fresh login", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();

    // Non-consuming status works prior to cancellation
    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(200);

    const cancelRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .set("X-Request-Id", "req-cancel-ok")
      .expect(200);

    const cancelBody = cancelRes.body as ErasureCancelResponseBody;
    expect(cancelBody.success).toBe(true);
    expect(cancelBody.meta.requestId).toBe("req-cancel-ok");
    expect(cancelBody.data.erasureStatus).toBe("CANCELLED");
    expect(cancelBody.data.accountStatus).toBe(AccountStatus.ACTIVE);
    expect(typeof cancelBody.data.erasureCancelledAt).toBe("string");

    const serialized = JSON.stringify(cancelBody);
    expect(serialized).not.toContain(initiated.email);
    expect(serialized).not.toContain(initiated.userName);
    expect(serialized).not.toContain(initiated.userId);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain(initiated.erasureActionToken);

    const userAfter = userRepository.getById(initiated.userId);
    expect(userAfter?.status).toBe(AccountStatus.ACTIVE);
    expect(userAfter?.erasureRequestedAt?.toISOString()).toBe(
      initiated.erasureRequestedAt,
    );
    expect(userAfter?.erasureScheduledAt).toBeNull();
    expect(userAfter?.erasureCancelledAt?.toISOString()).toBe(
      cancelBody.data.erasureCancelledAt,
    );
    expect(userAfter?.erasureCompletedAt).toBeNull();

    // Scoped action token is consumed after cancellation
    const expectedHash = createHash("sha256")
      .update(initiated.erasureActionToken)
      .digest("hex");
    expect(erasureActionTokenStore.tokensByHash.has(expectedHash)).toBe(false);
    expect(erasureActionTokenStore.locksByHash.has(expectedHash)).toBe(false);

    // Replay of consumed token fails with 401 VERIFICATION_TOKEN_INVALID
    const replayCancel = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(401);
    expect((replayCancel.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const replayStatus = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(401);
    expect((replayStatus.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    // Pre-erasure JWT remains invalidated via auth:revoked_user watermark
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${initiated.preErasureAccessToken}`)
      .expect(401);

    // Fresh login succeeds cleanly now that account is ACTIVE again
    await loginSampleUser(app, initiated.email);
  });

  it("never reactivates a BLOCKED account when cancelling pending erasure", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();
    const user = userRepository.getById(initiated.userId);
    const blockedAt = new Date("2026-12-28T05:00:00.000Z");
    if (user) {
      user.status = AccountStatus.BLOCKED;
      user.blockedAt = blockedAt;
    }

    const cancelRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(200);

    const cancelBody = cancelRes.body as ErasureCancelResponseBody;
    expect(cancelBody.data.erasureStatus).toBe("CANCELLED");
    expect(cancelBody.data.accountStatus).toBe(AccountStatus.BLOCKED);
    expect(user?.status).toBe(AccountStatus.BLOCKED);
    expect(user?.blockedAt).toEqual(blockedAt);
    expect(user?.erasureScheduledAt).toBeNull();

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: initiated.email,
        password: "StrongPassword!123",
      })
      .expect(403);
    expect((loginRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
  });

  it("returns 400 VALIDATION_ERROR for missing or malformed request payloads", async () => {
    for (const payload of [
      {},
      { erasureActionToken: "" },
      { erasureActionToken: "   " },
      { erasureActionToken: 12345 },
      {
        erasureActionToken: "valid_opaque_token_123456",
        userId: "550e8400-e29b-41d4-a716-446655440000",
      },
    ]) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request/cancel")
        .send(payload)
        .expect(400);

      expect((res.body as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("returns 401 VERIFICATION_TOKEN_INVALID for invalid/expired tokens and 409 ERASURE_CANCELLATION_EXPIRED for expired/completed/already-cancelled state", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: "unknown_valid_format_token_12345" })
      .expect(401);
    expect((unknownRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const initiated = await registerVerifyLoginAndRequestErasure();
    const user = userRepository.getById(initiated.userId);

    // Simulate expired 30-day grace period in DB
    if (user) {
      user.erasureScheduledAt = new Date(Date.now() - 10_000);
    }

    const expiredGraceRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(409);
    expect((expiredGraceRes.body as ErrorResponseBody).error.code).toBe(
      "ERASURE_CANCELLATION_EXPIRED",
    );

    // Simulate completed erasure in DB
    if (user) {
      user.erasureScheduledAt = new Date(Date.now() + 86_400_000);
      user.erasureCompletedAt = new Date();
    }
    const completedRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(409);
    expect((completedRes.body as ErrorResponseBody).error.code).toBe(
      "ERASURE_CANCELLATION_EXPIRED",
    );

    // Simulate already-cancelled state in DB
    if (user) {
      user.status = AccountStatus.ACTIVE;
      user.erasureCompletedAt = null;
      user.erasureCancelledAt = new Date();
      user.erasureScheduledAt = null;
    }
    const alreadyCancelledRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(409);
    expect((alreadyCancelledRes.body as ErrorResponseBody).error.code).toBe(
      "ERASURE_CANCELLATION_EXPIRED",
    );

    // Simulate expired token in Redis
    const tokenHash = createHash("sha256")
      .update(initiated.erasureActionToken)
      .digest("hex");
    const stored = erasureActionTokenStore.tokensByHash.get(tokenHash);
    if (stored) {
      stored.expiresAtMs = Date.now() - 1_000;
    }
    const expiredTokenRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(401);
    expect((expiredTokenRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("handles concurrent cancellations, releases token on DB failure for retry, and returns 503 if Redis commit fails post-commit", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();

    // Simulated DB failure releases lock so subsequent request succeeds
    userRepository.cancelAccountErasure.mockRejectedValueOnce(
      new Error("PostgreSQL transient failure"),
    );

    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(500);
    expect(JSON.stringify(dbFailRes.body)).not.toContain(
      "PostgreSQL transient failure",
    );

    const tokenHash = createHash("sha256")
      .update(initiated.erasureActionToken)
      .digest("hex");
    expect(erasureActionTokenStore.locksByHash.has(tokenHash)).toBe(false);
    expect(erasureActionTokenStore.tokensByHash.has(tokenHash)).toBe(true);

    // Retry succeeds cleanly and concurrent competitor fails cleanly
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request/cancel")
        .send({ erasureActionToken: initiated.erasureActionToken }),
      request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request/cancel")
        .send({ erasureActionToken: initiated.erasureActionToken }),
    ]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    // Redis commit failure after PG cancellation returns 503 SERVICE_UNAVAILABLE explicitly
    const initiated2 = await registerVerifyLoginAndRequestErasure(
      "player2@example.com",
      "player_two",
    );
    erasureActionTokenStore.commitReservation
      .mockRejectedValueOnce(new Error("Redis commit outage"))
      .mockRejectedValueOnce(new Error("Redis commit outage"));

    const partialFailRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated2.erasureActionToken })
      .expect(503);
    expect((partialFailRes.body as ErrorResponseBody).error.code).toBe(
      "SERVICE_UNAVAILABLE",
    );

    // Pre-commit lease loss before PG write aborts cleanly with 401 and keeps user pending so retry succeeds
    const initiated3 = await registerVerifyLoginAndRequestErasure(
      "player3@example.com",
      "player_three",
    );
    erasureActionTokenStore.renewReservation.mockResolvedValueOnce(false);

    const leaseLostRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated3.erasureActionToken })
      .expect(401);
    expect((leaseLostRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
    expect(userRepository.getById(initiated3.userId)?.status).toBe(
      AccountStatus.INACTIVE,
    );

    // Retry succeeds because DB was never mutated on lost lease
    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/cancel")
      .send({ erasureActionToken: initiated3.erasureActionToken })
      .expect(200);
  });
});
