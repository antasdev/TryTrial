import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountInactiveException,
  AccountSuspendedException,
  OtpDeliveryUnavailableException,
  OtpResendCooldownException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import { ResendOtpUseCase } from "./resend-otp.use-case";

describe("ResendOtpUseCase", () => {
  let useCase: ResendOtpUseCase;
  let userRepository: jest.Mocked<IUserRepository>;
  let otpService: jest.Mocked<IOtpService>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;
  let logger: jest.Mocked<IAppLogger>;

  const pendingUser = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "player@example.com",
    displayName: "Rahul Menon",
    status: AccountStatus.PENDING_VERIFICATION,
    emailVerifiedAt: null,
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
      findForVerificationByEmail: jest.fn().mockResolvedValue(pendingUser),
      findForVerificationById: jest.fn(),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(),
    };

    otpService = {
      generateOtp: jest.fn().mockReturnValue("654321"),
      generateOpaqueToken: jest.fn().mockReturnValue("issuance-id-1"),
      hashOtp: jest.fn().mockReturnValue("new-hmac-otp-hash"),
      hashToken: jest.fn(),
    };

    verificationStore = {
      storePendingVerification: jest.fn(),
      clearResendCooldown: jest.fn(),
      verifyAndReserveOtp: jest.fn(),
      consumeVerifiedOtp: jest.fn(),
      releaseOtpReservation: jest.fn(),
      issueResendOtp: jest.fn().mockResolvedValue({ status: "ISSUED" }),
      rollbackResendOtp: jest.fn().mockResolvedValue("ROLLED_BACK"),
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

    useCase = new ResendOtpUseCase(
      userRepository,
      otpService,
      verificationStore,
      emailSender,
      logger,
    );
  });

  it("resends OTP atomically for pending user and returns standard response", async () => {
    const result = await useCase.execute({ email: "  Player@Example.com " });

    expect(userRepository.findForVerificationByEmail).toHaveBeenCalledWith(
      "player@example.com",
    );
    expect(verificationStore.issueResendOtp).toHaveBeenCalledWith({
      userId: pendingUser.userId,
      otpHash: "new-hmac-otp-hash",
      issuanceId: "issuance-id-1",
      otpTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5,
      maxResendsPerHour: 5,
      hourlyWindowSeconds: 3600,
    });
    expect(emailSender.sendRegistrationOtp).toHaveBeenCalledWith({
      email: "player@example.com",
      displayName: "Rahul Menon",
      otp: "654321",
      expiresInMinutes: 10,
    });
    expect(result).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
  });

  it("returns generic anti-enumeration response for unknown email without Redis or SMTP writes", async () => {
    userRepository.findForVerificationByEmail.mockResolvedValueOnce(null);

    const result = await useCase.execute({ email: "unknown@example.com" });

    expect(result).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(otpService.generateOtp).not.toHaveBeenCalled();
    expect(verificationStore.issueResendOtp).not.toHaveBeenCalled();
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("rejects ACTIVE, BLOCKED, and INACTIVE accounts without touching Redis or SMTP", async () => {
    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: new Date(),
    });
    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      AccountAlreadyVerifiedException,
    );

    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.BLOCKED,
    });
    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      AccountSuspendedException,
    );

    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.INACTIVE,
    });
    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      AccountInactiveException,
    );

    expect(verificationStore.issueResendOtp).not.toHaveBeenCalled();
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("throws 429 OtpResendCooldownException when cooldown is active or hourly limit is exceeded", async () => {
    verificationStore.issueResendOtp.mockResolvedValueOnce({
      status: "COOLDOWN_ACTIVE",
      retryAfterSeconds: 45,
    });

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      OtpResendCooldownException,
    );

    verificationStore.issueResendOtp.mockResolvedValueOnce({
      status: "HOURLY_LIMIT_EXCEEDED",
      retryAfterSeconds: 1800,
    });

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      OtpResendCooldownException,
    );

    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("handles verification lock IN_PROGRESS and CONSUMED races safely", async () => {
    verificationStore.issueResendOtp.mockResolvedValueOnce({
      status: "IN_PROGRESS",
    });
    userRepository.findForVerificationByEmail
      .mockResolvedValueOnce(pendingUser)
      .mockResolvedValueOnce({
        ...pendingUser,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      });

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      AccountAlreadyVerifiedException,
    );

    verificationStore.issueResendOtp.mockResolvedValueOnce({
      status: "IN_PROGRESS",
    });
    userRepository.findForVerificationByEmail
      .mockResolvedValueOnce(pendingUser)
      .mockResolvedValueOnce(pendingUser);

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      OtpResendCooldownException,
    );
  });

  it("propagates Redis failure from issueResendOtp without sending email", async () => {
    verificationStore.issueResendOtp.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      "Redis unavailable",
    );
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();
  });

  it("performs issuance-specific Redis rollback and throws 503 SERVICE_UNAVAILABLE on SMTP failure", async () => {
    emailSender.sendRegistrationOtp.mockRejectedValueOnce(
      new Error("SMTP EAUTH credentials error"),
    );

    await expect(useCase.execute({ email: pendingUser.email })).rejects.toThrow(
      OtpDeliveryUnavailableException,
    );

    expect(verificationStore.rollbackResendOtp).toHaveBeenCalledWith(
      pendingUser.userId,
      "new-hmac-otp-hash",
      "issuance-id-1",
    );
    expect(logger.warn).toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("654321");
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      "new-hmac-otp-hash",
    );
  });

  it("supports concurrent resend attempts with only one issued", async () => {
    verificationStore.issueResendOtp
      .mockResolvedValueOnce({ status: "ISSUED" })
      .mockResolvedValueOnce({
        status: "COOLDOWN_ACTIVE",
        retryAfterSeconds: 60,
      });

    const [first, second] = await Promise.allSettled([
      useCase.execute({ email: pendingUser.email }),
      useCase.execute({ email: pendingUser.email }),
    ]);

    expect(first.status).toBe("fulfilled");
    expect(second.status).toBe("rejected");
    if (second.status === "rejected") {
      expect(second.reason).toBeInstanceOf(OtpResendCooldownException);
    }
  });
});
