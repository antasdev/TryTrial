import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import type { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";
import { registerSampleUser } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ResendSuccessBody {
  success: true;
  data: {
    otpSent: boolean;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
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

describe("POST /api/v1/auth/resend-otp (e2e)", () => {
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

  it("1-3. register -> cooldown expires -> resend invalidates old OTP and new OTP verifies account", async () => {
    const reg = await registerSampleUser(app, emailSender);

    verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil =
      Date.now() - 1000;

    const resendRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "  PLAYER@EXAMPLE.COM " })
      .expect(200);

    const resendBody = resendRes.body as ResendSuccessBody;
    expect(resendBody.success).toBe(true);
    expect(resendBody.data).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });

    const newOtp = emailSender.getOtps(reg.email)[1];
    expect(newOtp).toMatch(/^\d{6}$/);

    // Old OTP must fail immediately after resend replacement
    const oldOtpRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: reg.otp })
      .expect(400);
    expect((oldOtpRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    // New OTP activates account
    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: newOtp })
      .expect(200);
    expect((verifyRes.body as { data: { status: string } }).data.status).toBe(
      "ACTIVE",
    );
  });

  it("4. resets failed verification attempts back to zero after resend", async () => {
    const reg = await registerSampleUser(app, emailSender);

    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: reg.email, otp: "000000" })
        .expect(400);
    }
    expect(verificationStore.otpByUserId.get(reg.userId)?.attempts).toBe(4);

    verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil = 0;
    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(200);

    expect(verificationStore.otpByUserId.get(reg.userId)?.attempts).toBe(0);

    // Full 5 wrong attempts remain possible on the newly issued OTP
    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: reg.email, otp: "000000" })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: "000000" })
      .expect(429);
  });

  it("5-6. enforces 60s cooldown and 5-per-hour resend cap without resetting quota TTL", async () => {
    const reg = await registerSampleUser(app, emailSender);

    const withinCooldownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(429);
    expect((withinCooldownRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_RESEND_COOLDOWN",
    );

    let firstQuotaExpiry = 0;
    for (let i = 1; i <= 5; i += 1) {
      verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil = 0;
      await request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email })
        .expect(200);

      if (i === 1) {
        firstQuotaExpiry = verificationStore.resendQuotaByUserId.get(
          reg.userId,
        )!.expiresAt;
      } else {
        expect(
          verificationStore.resendQuotaByUserId.get(reg.userId)!.expiresAt,
        ).toBe(firstQuotaExpiry);
      }
    }

    verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil = 0;
    const sixthRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(429);
    expect((sixthRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_RESEND_COOLDOWN",
    );
  });

  it("7. handles concurrent resend requests atomically so only one succeeds", async () => {
    const reg = await registerSampleUser(app, emailSender);
    verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil = 0;

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email }),
      request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 429]);
    expect(verificationStore.resendQuotaByUserId.get(reg.userId)?.count).toBe(
      1,
    );
  });

  it("8. recovers pending account created when registration failed to store Redis OTP", async () => {
    verificationStore.storePendingVerification.mockRejectedValueOnce(
      new Error("Redis outage during registration"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: "recover@example.com",
        password: "StrongPassword!123",
        userName: "recover_1",
        displayName: "Recover User",
      })
      .expect(503);

    expect(userRepository.getByEmail("recover@example.com")?.status).toBe(
      AccountStatus.PENDING_VERIFICATION,
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "recover@example.com" })
      .expect(200);

    const recoveredOtp = emailSender.getLatestOtp("recover@example.com");
    expect(recoveredOtp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "recover@example.com", otp: recoveredOtp })
      .expect(200);
    expect((verifyRes.body as { data: { status: string } }).data.status).toBe(
      "ACTIVE",
    );
  });

  it("returns generic anti-enumeration 200 for unknown email and rolls back on 503 SMTP outage", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "nonexistent@example.com" })
      .expect(200);
    expect((unknownRes.body as ResendSuccessBody).data).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();

    const reg = await registerSampleUser(app, emailSender, {
      email: "smtpfail@example.com",
      userName: "smtp_1",
    });
    verificationStore.otpByUserId.get(reg.userId)!.cooldownUntil = 0;

    emailSender.sendRegistrationOtp.mockRejectedValueOnce(
      new Error("Brevo SMTP socket timeout"),
    );

    const smtpFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(503);

    const failBody = smtpFailRes.body as ErrorResponseBody;
    expect(failBody.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(JSON.stringify(failBody)).not.toContain("Brevo");
    expect(verificationStore.otpByUserId.get(reg.userId)?.cooldownUntil).toBe(
      0,
    );
    expect(verificationStore.resendQuotaByUserId.has(reg.userId)).toBe(false);

    // User can retry immediately without penalty
    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(200);
  });
});
