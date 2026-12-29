import { AccountStatus } from "../../domain/enums/account-status.enum";
import { PasswordResetCooldownException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordResetStore } from "../interfaces/password-reset-store.interface";
import { ForgotPasswordUseCase } from "./forgot-password.use-case";

describe("ForgotPasswordUseCase", () => {
  let userRepository: jest.Mocked<IUserRepository>;
  let otpService: jest.Mocked<IOtpService>;
  let passwordResetStore: jest.Mocked<IPasswordResetStore>;
  let emailSender: jest.Mocked<IEmailSender>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: ForgotPasswordUseCase;

  const activeUser = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "rahul@example.com",
    displayName: "Rahul Menon",
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
  };

  beforeEach(() => {
    userRepository = {
      findById: jest.fn(),
      findOwnProfileByUserId: jest.fn(),
      findPublicProfileByUserId: jest.fn(),
      updateOwnProfileByUserId: jest.fn(),
      updateOwnProfileImageByUserId: jest.fn(),
      existsByEmail: jest.fn(),
      existsByUserName: jest.fn(),
      createPendingUserWithProfile: jest.fn(),
      findForVerificationByEmail: jest.fn(),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(),
      findForPasswordResetByEmail: jest.fn().mockResolvedValue(activeUser),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(),
    };

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest
        .fn()
        .mockReturnValue("raw_secret_reset_token_123456"),
      hashOtp: jest.fn(),
      hashToken: jest
        .fn()
        .mockImplementation((value: string) => `sha256:${value}`),
    };

    passwordResetStore = {
      checkAndRecordCooldown: jest
        .fn()
        .mockResolvedValue({ status: "ALLOWED" }),
      issueResetToken: jest.fn().mockResolvedValue(undefined),
      rollbackIssuedToken: jest.fn().mockResolvedValue(undefined),
      reserveResetToken: jest.fn(),
      confirmResetTokenReservation: jest.fn(),
      releaseResetTokenReservation: jest.fn(),
      consumeResetToken: jest.fn(),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn(),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new ForgotPasswordUseCase(
      userRepository,
      otpService,
      passwordResetStore,
      emailSender,
      logger,
      {
        frontendOrigin: "https://app.trytrial.com",
        resetTtlSeconds: 900,
      },
    );
  });

  it("issues a hashed reset token in Redis and sends email for an active verified account", async () => {
    const result = await useCase.execute({ email: "  Rahul@Example.com " });

    expect(result).toEqual({
      requested: true,
      message:
        "If an account with that email exists, password reset instructions have been sent.",
    });

    expect(passwordResetStore.checkAndRecordCooldown).toHaveBeenCalledWith({
      emailHash: "sha256:rahul@example.com",
      cooldownSeconds: 60,
      maxRequestsPerHour: 5,
      hourlyWindowSeconds: 3600,
    });
    expect(passwordResetStore.issueResetToken).toHaveBeenCalledWith({
      userId: activeUser.userId,
      emailHash: "sha256:rahul@example.com",
      tokenHash: "sha256:raw_secret_reset_token_123456",
      ttlSeconds: 900,
    });
    expect(emailSender.sendPasswordReset).toHaveBeenCalledWith({
      email: "rahul@example.com",
      displayName: "Rahul Menon",
      resetUrl:
        "https://app.trytrial.com/reset-password#token=raw_secret_reset_token_123456",
      expiresInMinutes: 15,
    });

    // Must never log the raw token or resetUrl
    const allLogs = JSON.stringify([
      logger.info.mock.calls,
      logger.warn.mock.calls,
      logger.error.mock.calls,
    ]);
    expect(allLogs).not.toContain("raw_secret_reset_token_123456");
  });

  it("returns the exact same generic response for unknown, unverified, or suspended emails without issuing tokens", async () => {
    const expected = {
      requested: true,
      message:
        "If an account with that email exists, password reset instructions have been sent.",
    };

    userRepository.findForPasswordResetByEmail.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({ email: "unknown@example.com" }),
    ).resolves.toEqual(expected);

    userRepository.findForPasswordResetByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });
    await expect(
      useCase.execute({ email: "unverified@example.com" }),
    ).resolves.toEqual(expected);

    userRepository.findForPasswordResetByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.BLOCKED,
    });
    await expect(
      useCase.execute({ email: "blocked@example.com" }),
    ).resolves.toEqual(expected);

    userRepository.findForPasswordResetByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.INACTIVE,
    });
    await expect(
      useCase.execute({ email: "inactive@example.com" }),
    ).resolves.toEqual(expected);

    expect(passwordResetStore.issueResetToken).not.toHaveBeenCalled();
    expect(emailSender.sendPasswordReset).not.toHaveBeenCalled();
  });

  it("enforces email-hash cooldown and hourly quota equally without enumeration", async () => {
    passwordResetStore.checkAndRecordCooldown.mockResolvedValueOnce({
      status: "COOLDOWN_ACTIVE",
      retryAfterSeconds: 42,
    });

    await expect(
      useCase.execute({ email: "unknown@example.com" }),
    ).rejects.toMatchObject({
      code: "PASSWORD_RESET_COOLDOWN",
      statusCode: 429,
      details: { retryAfterSeconds: 42 },
    });

    passwordResetStore.checkAndRecordCooldown.mockResolvedValueOnce({
      status: "HOURLY_LIMIT_EXCEEDED",
      retryAfterSeconds: 1800,
    });

    await expect(
      useCase.execute({ email: "unknown@example.com" }),
    ).rejects.toBeInstanceOf(PasswordResetCooldownException);
  });

  it("retries transient email failure once, then rolls back token & returns identical 200 generic response without leaking token", async () => {
    emailSender.sendPasswordReset
      .mockRejectedValueOnce(new Error("Transient SMTP glitch"))
      .mockResolvedValueOnce(undefined);

    const retrySuccess = await useCase.execute({ email: "rahul@example.com" });
    expect(retrySuccess.requested).toBe(true);
    expect(emailSender.sendPasswordReset).toHaveBeenCalledTimes(2);
    expect(passwordResetStore.rollbackIssuedToken).not.toHaveBeenCalled();

    jest.clearAllMocks();
    passwordResetStore.checkAndRecordCooldown.mockResolvedValue({
      status: "ALLOWED",
    });
    userRepository.findForPasswordResetByEmail.mockResolvedValue(activeUser);
    emailSender.sendPasswordReset.mockRejectedValue(
      new Error("SMTP relay unreachable"),
    );

    const failFallback = await useCase.execute({ email: "rahul@example.com" });
    expect(failFallback).toEqual({
      requested: true,
      message:
        "If an account with that email exists, password reset instructions have been sent.",
    });
    expect(emailSender.sendPasswordReset).toHaveBeenCalledTimes(2);
    expect(passwordResetStore.rollbackIssuedToken).toHaveBeenCalledWith(
      "sha256:raw_secret_reset_token_123456",
      activeUser.userId,
      "sha256:rahul@example.com",
    );
    expect(logger.warn).toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      "raw_secret_reset_token_123456",
    );
  });

  it("returns identical generic response and logs safely if Redis issueResetToken fails", async () => {
    passwordResetStore.issueResetToken.mockRejectedValueOnce(
      new Error("Redis timeout"),
    );

    const result = await useCase.execute({ email: "rahul@example.com" });
    expect(result.requested).toBe(true);
    expect(emailSender.sendPasswordReset).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to persist password reset token in Redis for eligible user",
      {
        userId: activeUser.userId,
        errorName: "Error",
      },
    );
  });
});
