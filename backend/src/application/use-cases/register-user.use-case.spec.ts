import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  EmailAlreadyRegisteredException,
  UsernameTakenException,
  VerificationSetupUnavailableException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import { RegisterUserUseCase } from "./register-user.use-case";

describe("RegisterUserUseCase", () => {
  let useCase: RegisterUserUseCase;
  let userRepository: jest.Mocked<IUserRepository>;
  let passwordHasher: jest.Mocked<IPasswordHasher>;
  let otpService: jest.Mocked<IOtpService>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;
  let logger: jest.Mocked<IAppLogger>;

  const validCommand = {
    email: "Rahul@Example.com",
    password: "StrongPassword!123",
    userName: "Rahul_Kerala",
    displayName: "Rahul Menon",
  };

  beforeEach(() => {
    userRepository = {
      findById: jest.fn(),
      findOwnProfileByUserId: jest.fn(),
      findPublicProfileByUserId: jest.fn(),
      updateOwnProfileByUserId: jest.fn(),
      updateOwnProfileImageByUserId: jest.fn(),
      existsByEmail: jest.fn().mockResolvedValue(false),
      existsByUserName: jest.fn().mockResolvedValue(false),
      createPendingUserWithProfile: jest.fn().mockResolvedValue({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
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

    passwordHasher = {
      hash: jest.fn().mockResolvedValue("$argon2id$v=19$m=65536$hashed"),
      verify: jest.fn(),
    };

    otpService = {
      generateOtp: jest.fn().mockReturnValue("482910"),
      generateOpaqueToken: jest
        .fn()
        .mockReturnValue("opaque-verification-token"),
      hashOtp: jest.fn().mockReturnValue("hmac-otp-hash"),
      hashToken: jest.fn().mockReturnValue("sha256-token-hash"),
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
      clearPendingVerification: jest.fn(),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new RegisterUserUseCase(
      userRepository,
      passwordHasher,
      otpService,
      verificationStore,
      emailSender,
      logger,
    );
  });

  it("registers a new pending user, stores hashed OTP/token in Redis, sends email, and returns safe result", async () => {
    const result = await useCase.execute(validCommand);

    expect(userRepository.existsByEmail).toHaveBeenCalledWith(
      "rahul@example.com",
    );
    expect(userRepository.existsByUserName).toHaveBeenCalledWith(
      "rahul_kerala",
    );
    expect(passwordHasher.hash).toHaveBeenCalledWith("StrongPassword!123");
    expect(userRepository.createPendingUserWithProfile).toHaveBeenCalledWith({
      email: "rahul@example.com",
      passwordHash: "$argon2id$v=19$m=65536$hashed",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
    expect(otpService.hashOtp).toHaveBeenCalledWith("482910");
    expect(otpService.hashToken).toHaveBeenCalledWith(
      "opaque-verification-token",
    );
    expect(verificationStore.storePendingVerification).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      otpHash: "hmac-otp-hash",
      verificationTokenHash: "sha256-token-hash",
      otpTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5,
    });
    expect(emailSender.sendRegistrationOtp).toHaveBeenCalledWith({
      email: "rahul@example.com",
      displayName: "Rahul Menon",
      otp: "482910",
      expiresInMinutes: 10,
    });
    expect(result).toEqual({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      verificationToken: "opaque-verification-token",
      verificationTokenExpiresInSeconds: 600,
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(JSON.stringify(result)).not.toContain("482910");
    expect(JSON.stringify(result)).not.toContain("StrongPassword!123");
    expect(JSON.stringify(result)).not.toContain("$argon2id$");
  });

  it("rejects duplicate email before hashing or persisting", async () => {
    userRepository.existsByEmail.mockResolvedValue(true);

    await expect(useCase.execute(validCommand)).rejects.toThrow(
      EmailAlreadyRegisteredException,
    );
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(userRepository.createPendingUserWithProfile).not.toHaveBeenCalled();
    expect(verificationStore.storePendingVerification).not.toHaveBeenCalled();
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("rejects duplicate username before hashing or persisting", async () => {
    userRepository.existsByUserName.mockResolvedValue(true);

    await expect(useCase.execute(validCommand)).rejects.toThrow(
      UsernameTakenException,
    );
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(userRepository.createPendingUserWithProfile).not.toHaveBeenCalled();
    expect(verificationStore.storePendingVerification).not.toHaveBeenCalled();
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("keeps user pending, clears cooldown, and returns otpSent: false when email delivery fails", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValue(
      new Error("SMTP connection refused"),
    );

    const result = await useCase.execute(validCommand);

    expect(verificationStore.clearResendCooldown).toHaveBeenCalledWith(
      "550e8400-e29b-41d4-a716-446655440000",
    );
    expect(result).toEqual({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      verificationToken: "opaque-verification-token",
      verificationTokenExpiresInSeconds: 600,
      otpSent: false,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 0,
    });
    expect(logger.warn).toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("482910");
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      "StrongPassword!123",
    );
  });

  it("keeps active cooldown (60s) when clearing resend cooldown fails after email failure", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValue(
      new Error("SMTP connection refused"),
    );
    verificationStore.clearResendCooldown.mockRejectedValue(
      new Error("Redis timeout"),
    );

    const result = await useCase.execute(validCommand);

    expect(result).toEqual({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      verificationToken: "opaque-verification-token",
      verificationTokenExpiresInSeconds: 600,
      otpSent: false,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("482910");
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      "StrongPassword!123",
    );
  });

  it("throws VerificationSetupUnavailableException (503) without exposing userId when Redis fails after DB commit", async () => {
    verificationStore.storePendingVerification.mockRejectedValue(
      new Error("Redis ECONNREFUSED"),
    );

    let thrown: unknown;
    try {
      await useCase.execute(validCommand);
    } catch (error: unknown) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(VerificationSetupUnavailableException);
    const details = (thrown as VerificationSetupUnavailableException)
      .details as Record<string, unknown>;
    expect(details).toEqual({
      status: "PENDING_VERIFICATION",
      otpSent: false,
      recoveryEndpoint: "/api/v1/auth/resend-otp",
    });
    expect(details).not.toHaveProperty("userId");
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("482910");
  });

  it("propagates database failure without storing OTP or sending email", async () => {
    userRepository.createPendingUserWithProfile.mockRejectedValue(
      new Error("Database connection lost"),
    );

    await expect(useCase.execute(validCommand)).rejects.toThrow(
      "Database connection lost",
    );
    expect(verificationStore.storePendingVerification).not.toHaveBeenCalled();
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });
});
