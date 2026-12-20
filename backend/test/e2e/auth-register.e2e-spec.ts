import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { DEFAULT_TEST_USER_ID } from "../factories/user.factory";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import type { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";
import { createE2eApp } from "../helpers/create-e2e-app";

interface SuccessRegisterResponse {
  success: boolean;
  data: {
    userId: string;
    email: string;
    role: string;
    status: string;
    verificationToken: string;
    verificationTokenExpiresInSeconds: number;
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
  success: boolean;
  error: {
    code: string;
    message: string;
    details?: Array<{ field?: string; message?: string }> &
      Record<string, unknown>;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/auth/register (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let verificationStore: InMemoryVerificationStore;
  let emailSender: FakeEmailSender;

  const validPayload = {
    email: "player@example.com",
    password: "StrongPassword!123",
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
  };

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    verificationStore = ctx.verificationStore;
    emailSender = ctx.emailSender;

    userRepository.createPendingUserWithProfile.mockResolvedValue({
      userId: DEFAULT_TEST_USER_ID,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("creates pending user, hashes password with Argon2id, stores OTP hash, sends email, and omits secrets", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(201);

    const body = response.body as SuccessRegisterResponse;
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({
      userId: DEFAULT_TEST_USER_ID,
      email: "player@example.com",
      role: "USER",
      status: "PENDING_VERIFICATION",
      verificationTokenExpiresInSeconds: 600,
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(typeof body.data.verificationToken).toBe("string");
    expect(body.data.verificationToken.length).toBeGreaterThan(10);
    expect(typeof body.meta.requestId).toBe("string");
    expect(response.headers["x-request-id"]).toBe(body.meta.requestId);

    const persistArg =
      userRepository.createPendingUserWithProfile.mock.calls[0]?.[0];
    expect(persistArg?.passwordHash.startsWith("$argon2id$")).toBe(true);

    const emailArg = emailSender.sendRegistrationOtp.mock.calls[0]?.[0];
    expect(emailArg?.otp).toMatch(/^\d{6}$/);

    const serializedBody = JSON.stringify(body);
    expect(serializedBody).not.toContain("passwordHash");
    expect(serializedBody).not.toContain("StrongPassword!123");
    expect(serializedBody).not.toContain(emailArg?.otp ?? "");
  });

  it("returns 400 VALIDATION_ERROR with field details on invalid input", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: "not-an-email",
        password: "weak",
        userName: "ab",
        displayName: "A",
      })
      .expect(400);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(body.error.details)).toBe(true);
    expect(userRepository.createPendingUserWithProfile).not.toHaveBeenCalled();
  });

  it("returns 409 EMAIL_ALREADY_REGISTERED when email exists", async () => {
    userRepository.existsByEmail.mockResolvedValueOnce(true);

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(409);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
  });

  it("returns 409 USERNAME_TAKEN when username exists", async () => {
    userRepository.existsByUserName.mockResolvedValueOnce(true);

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(409);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("USERNAME_TAKEN");
  });

  it("returns 201 with otpSent: false and resendCooldownSeconds: 0 when SMTP fails", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValueOnce(
      new Error("SMTP timeout"),
    );

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(201);

    const body = response.body as SuccessRegisterResponse;
    expect(body.success).toBe(true);
    expect(body.data.status).toBe("PENDING_VERIFICATION");
    expect(body.data.otpSent).toBe(false);
    expect(body.data.resendCooldownSeconds).toBe(0);
    expect(verificationStore.clearResendCooldown).toHaveBeenCalledWith(
      DEFAULT_TEST_USER_ID,
    );
  });

  it("returns 201 with otpSent: false and resendCooldownSeconds: 60 when SMTP fails and cooldown clear fails", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValueOnce(
      new Error("SMTP timeout"),
    );
    verificationStore.clearResendCooldown.mockRejectedValueOnce(
      new Error("Redis timeout"),
    );

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(201);

    const body = response.body as SuccessRegisterResponse;
    expect(body.success).toBe(true);
    expect(body.data.status).toBe("PENDING_VERIFICATION");
    expect(body.data.otpSent).toBe(false);
    expect(body.data.resendCooldownSeconds).toBe(60);
  });

  it("returns 503 SERVICE_UNAVAILABLE with recovery guidance when Redis fails after DB commit", async () => {
    verificationStore.storePendingVerification.mockRejectedValueOnce(
      new Error("Redis down"),
    );

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(503);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(body.error.details).toMatchObject({
      status: "PENDING_VERIFICATION",
      otpSent: false,
      recoveryEndpoint: "/api/v1/auth/resend-otp",
    });
    expect(body.error.details).not.toHaveProperty("userId");
  });

  it("returns 500 INTERNAL_SERVER_ERROR without leaking internal details when DB fails", async () => {
    userRepository.createPendingUserWithProfile.mockRejectedValueOnce(
      new Error("pg connection string leaked internal error"),
    );

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(500);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(JSON.stringify(body)).not.toContain("pg connection string");
  });
});
