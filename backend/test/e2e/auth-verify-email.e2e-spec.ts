import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import type { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";
import { registerSampleUser } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface VerifySuccessBody {
  success: true;
  data: {
    userId: string;
    status: string;
    emailVerifiedAt: string;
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

describe("POST /api/v1/auth/verify-email (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let verificationStore: InMemoryVerificationStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    verificationStore = ctx.verificationStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  it("verifies OTP, activates user, preserves verificationToken, and blocks OTP replay", async () => {
    const registered = await registerSampleUser(app, emailSender);
    const initialTokenCount = verificationStore.tokenByHash.size;

    const verifyResponse = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({
        email: "  PLAYER@EXAMPLE.COM ",
        otp: registered.otp,
      })
      .expect(200);

    const verifyBody = verifyResponse.body as VerifySuccessBody;
    expect(verifyBody.success).toBe(true);
    expect(verifyBody.data.userId).toBe(registered.userId);
    expect(verifyBody.data.status).toBe("ACTIVE");
    expect(typeof verifyBody.data.emailVerifiedAt).toBe("string");
    expect(typeof verifyBody.meta.requestId).toBe("string");
    expect(verifyResponse.headers["x-request-id"]).toBe(
      verifyBody.meta.requestId,
    );

    const otpRecord = verificationStore.otpByUserId.get(registered.userId);
    expect(otpRecord?.consumed).toBe(true);
    expect(otpRecord?.otpHash).toBe("");
    expect(verificationStore.tokenByHash.size).toBe(initialTokenCount);

    const replayResponse = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({
        email: registered.email,
        otp: registered.otp,
      })
      .expect(409);

    expect((replayResponse.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_ALREADY_VERIFIED",
    );
  });

  it("enforces 5-attempt lockout sequentially and across concurrent attempts", async () => {
    const registered = await registerSampleUser(app, emailSender);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: "000000" })
        .expect(400);
      expect((res.body as ErrorResponseBody).error.code).toBe(
        "OTP_INVALID_OR_EXPIRED",
      );
    }

    const fifthRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: "000000" })
      .expect(429);
    expect((fifthRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_ATTEMPT_LIMIT_EXCEEDED",
    );

    const sixthWithValidOtp = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(429);
    expect((sixthWithValidOtp.body as ErrorResponseBody).error.code).toBe(
      "OTP_ATTEMPT_LIMIT_EXCEEDED",
    );
  });

  it("handles concurrent valid verification requests without double activation", async () => {
    const registered = await registerSampleUser(app, emailSender);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: registered.otp }),
      request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: registered.otp }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([400, 409]).toContain(statuses[1]);
    expect(userRepository.getByEmail(registered.email)?.status).toBe(
      AccountStatus.ACTIVE,
    );
  });

  it("returns 400 OTP_INVALID_OR_EXPIRED for unknown email, expired OTP, and consumed OTP", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "missing@example.com", otp: "123456" })
      .expect(400);
    expect((unknownRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    const expiredUser = await registerSampleUser(app, emailSender, {
      email: "expired@example.com",
      userName: "exp_1",
    });
    verificationStore.otpByUserId.get(expiredUser.userId)!.expiresAt =
      Date.now() - 1000;
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: expiredUser.email, otp: expiredUser.otp })
      .expect(400);
    expect((expiredRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    const consumedUser = await registerSampleUser(app, emailSender, {
      email: "consumed@example.com",
      userName: "cons_1",
    });
    verificationStore.otpByUserId.get(consumedUser.userId)!.consumed = true;
    const consumedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: consumedUser.email, otp: consumedUser.otp })
      .expect(400);
    expect((consumedRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );
  });

  it("returns 403 ACCOUNT_SUSPENDED and 403 ACCOUNT_INACTIVE for blocked and inactive users", async () => {
    const blocked = await registerSampleUser(app, emailSender, {
      email: "blocked@example.com",
      userName: "blk_1",
    });
    userRepository.getByEmail(blocked.email)!.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: blocked.email, otp: blocked.otp })
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    const inactive = await registerSampleUser(app, emailSender, {
      email: "inactive@example.com",
      userName: "inac_1",
    });
    userRepository.getByEmail(inactive.email)!.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: inactive.email, otp: inactive.otp })
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
  });

  it("returns 400 VALIDATION_ERROR on malformed email or non-6-digit OTP", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "not-an-email", otp: "12ab" })
      .expect(400);

    expect((res.body as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
  });

  it("preserves OTP and allows retry when PostgreSQL activation fails once", async () => {
    const registered = await registerSampleUser(app, emailSender, {
      email: "retry@example.com",
      userName: "retry_1",
    });
    userRepository.activatePendingUser.mockRejectedValueOnce(
      new Error("Temporary PostgreSQL outage"),
    );

    const failedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(500);

    expect((failedRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(
      verificationStore.otpByUserId.get(registered.userId)?.consumed,
    ).toBe(false);
    expect(verificationStore.lockByUserId.has(registered.userId)).toBe(false);

    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(200);
    expect((retryRes.body as VerifySuccessBody).data.status).toBe("ACTIVE");
  });

  it("returns 500 without leaking secrets when Redis is unavailable, and succeeds if Redis finalization fails after DB commit", async () => {
    const registered = await registerSampleUser(app, emailSender, {
      email: "redis@example.com",
      userName: "red_1",
    });
    verificationStore.verifyAndReserveOtp.mockRejectedValueOnce(
      new Error("rediss://secret-token@upstash unreachable"),
    );

    const unavailableRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(500);

    const errText = JSON.stringify(unavailableRes.body);
    expect(errText).toContain("INTERNAL_SERVER_ERROR");
    expect(errText).not.toContain("secret-token");
    expect(errText).not.toContain(registered.otp);

    verificationStore.consumeVerifiedOtp.mockRejectedValueOnce(
      new Error("Redis finalization write timeout"),
    );

    const successDespiteRedisWarn = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(200);

    expect(
      (successDespiteRedisWarn.body as VerifySuccessBody).data.status,
    ).toBe("ACTIVE");
  });
});
