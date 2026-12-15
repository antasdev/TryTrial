import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
} from "../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";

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
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  const validPayload = {
    email: "player@example.com",
    password: "StrongPassword!123",
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
  };

  beforeEach(async () => {
    userRepository = {
      findById: jest.fn(),
      existsByEmail: jest.fn().mockResolvedValue(false),
      existsByUserName: jest.fn().mockResolvedValue(false),
      createPendingUserWithProfile: jest.fn().mockResolvedValue({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
      findForVerificationByEmail: jest.fn(),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(),
    };

    verificationStore = {
      storePendingVerification: jest.fn().mockResolvedValue(undefined),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
      verifyAndReserveOtp: jest.fn(),
      consumeVerifiedOtp: jest.fn(),
      releaseOtpReservation: jest.fn(),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          if (key === "OTP_HMAC_SECRET") return "test-otp-hmac-secret";
          if (key === "NODE_ENV") return "test";
          return undefined;
        },
      })
      .overrideProvider(USER_REPOSITORY)
      .useValue(userRepository)
      .overrideProvider(VERIFICATION_STORE)
      .useValue(verificationStore)
      .overrideProvider(EMAIL_SENDER)
      .useValue(emailSender)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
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
      userId: "550e8400-e29b-41d4-a716-446655440000",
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
    userRepository.existsByEmail.mockResolvedValue(true);

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(409);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
  });

  it("returns 409 USERNAME_TAKEN when username exists", async () => {
    userRepository.existsByUserName.mockResolvedValue(true);

    const response = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send(validPayload)
      .expect(409);

    const body = response.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("USERNAME_TAKEN");
  });

  it("returns 201 with otpSent: false and resendCooldownSeconds: 0 when SMTP fails", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValue(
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
      "550e8400-e29b-41d4-a716-446655440000",
    );
  });

  it("returns 201 with otpSent: false and resendCooldownSeconds: 60 when SMTP fails and cooldown clear fails", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValue(
      new Error("SMTP timeout"),
    );
    verificationStore.clearResendCooldown.mockRejectedValue(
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
    verificationStore.storePendingVerification.mockRejectedValue(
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
    userRepository.createPendingUserWithProfile.mockRejectedValue(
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
