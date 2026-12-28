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

interface ErasureStatusResponseBody {
  success: true;
  data: {
    erasureStatus: string;
    erasureRequestedAt: string | null;
    erasureScheduledAt: string | null;
    erasureCancelledAt: string | null;
    erasureCompletedAt: string | null;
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

describe("POST /api/v1/users/me/erasure-request/status (e2e)", () => {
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
    jest.useRealTimers();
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
      ...erasureBody.data,
    };
  };

  it("retrieves PENDING status repeatedly without consuming token, preserves future cancellation eligibility, and leaks no PII", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();

    const firstRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .set("X-Request-Id", "req-erasure-status-1")
      .expect(200);

    const firstBody = firstRes.body as ErasureStatusResponseBody;
    expect(firstBody.success).toBe(true);
    expect(firstBody.meta.requestId).toBe("req-erasure-status-1");
    expect(firstBody.data).toEqual({
      erasureStatus: "PENDING",
      erasureRequestedAt: initiated.erasureRequestedAt,
      erasureScheduledAt: initiated.erasureScheduledAt,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });

    const serialized = JSON.stringify(firstBody);
    expect(serialized).not.toContain(initiated.email);
    expect(serialized).not.toContain(initiated.userName);
    expect(serialized).not.toContain(initiated.userId);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("erasureActionToken");

    // Repeated lookup succeeds with the exact same token
    const secondRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(200);
    expect((secondRes.body as ErasureStatusResponseBody).data).toEqual(
      firstBody.data,
    );

    // Token remains intact in store for subsequent cancellation reservation
    const expectedHash = createHash("sha256")
      .update(initiated.erasureActionToken)
      .digest("hex");
    expect(erasureActionTokenStore.tokensByHash.has(expectedHash)).toBe(true);
    expect(erasureActionTokenStore.locksByHash.has(expectedHash)).toBe(false);
    await expect(
      erasureActionTokenStore.reserveForCancellation({
        tokenHash: expectedHash,
        lockToken: "future-cancel-lock",
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: initiated.userId });
  });

  it("reflects CANCELLED and COMPLETED statuses and timestamps from PostgreSQL", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();
    const user = userRepository.getById(initiated.userId);
    const cancelledAt = new Date("2026-12-29T12:00:00.000Z");
    if (user) {
      user.status = AccountStatus.ACTIVE;
      user.erasureScheduledAt = null;
      user.erasureCancelledAt = cancelledAt;
    }

    const cancelledRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(200);

    expect((cancelledRes.body as ErasureStatusResponseBody).data).toEqual({
      erasureStatus: "CANCELLED",
      erasureRequestedAt: initiated.erasureRequestedAt,
      erasureScheduledAt: null,
      erasureCancelledAt: cancelledAt.toISOString(),
      erasureCompletedAt: null,
    });

    const completedAt = new Date("2027-01-27T12:00:00.000Z");
    if (user) {
      user.status = AccountStatus.INACTIVE;
      user.erasureCancelledAt = null;
      user.erasureCompletedAt = completedAt;
    }

    const completedRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(200);

    expect((completedRes.body as ErasureStatusResponseBody).data).toEqual({
      erasureStatus: "COMPLETED",
      erasureRequestedAt: initiated.erasureRequestedAt,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: completedAt.toISOString(),
    });
  });

  it("returns 400 VALIDATION_ERROR for missing or malformed request payloads", async () => {
    for (const payload of [
      {},
      { erasureActionToken: "" },
      { erasureActionToken: "   " },
      { erasureActionToken: 12345 },
      {
        erasureActionToken: "valid_opaque_token_123456",
        email: "player@example.com",
      },
    ]) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/users/me/erasure-request/status")
        .send(payload)
        .expect(400);

      expect((res.body as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("returns 401 VERIFICATION_TOKEN_INVALID for unknown, expired, or orphaned tokens", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: "unknown_valid_format_token_12345" })
      .expect(401);
    expect((unknownRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const initiated = await registerVerifyLoginAndRequestErasure();

    // Simulate missing user record in PostgreSQL
    userRepository.usersById.delete(initiated.userId);
    const missingUserRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(401);
    expect((missingUserRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    // Simulate expired token in Redis store
    const tokenHash = createHash("sha256")
      .update(initiated.erasureActionToken)
      .digest("hex");
    const stored = erasureActionTokenStore.tokensByHash.get(tokenHash);
    if (stored) {
      stored.expiresAtMs = Date.now() - 1_000;
    }

    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(401);
    expect((expiredRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("returns 500 without exposing database internals on database failure", async () => {
    const initiated = await registerVerifyLoginAndRequestErasure();

    userRepository.findErasureStatusByUserId.mockRejectedValueOnce(
      new Error("PostgreSQL connection refused at internal host"),
    );

    const res = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request/status")
      .send({ erasureActionToken: initiated.erasureActionToken })
      .expect(500);

    const body = res.body as ErrorResponseBody;
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("PostgreSQL connection refused");
    expect(serialized).not.toContain(initiated.erasureActionToken);
  });
});
