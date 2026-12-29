import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountInactiveException,
  AccountSuspendedException,
  OtpAttemptLimitExceededException,
  OtpInvalidOrExpiredException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import { VerifyEmailUseCase } from "./verify-email.use-case";

describe("VerifyEmailUseCase", () => {
  let useCase: VerifyEmailUseCase;
  let userRepository: jest.Mocked<IUserRepository>;
  let otpService: jest.Mocked<IOtpService>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let logger: jest.Mocked<IAppLogger>;

  const pendingUser = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "player@example.com",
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
      activatePendingUser: jest.fn().mockResolvedValue({
        status: "ACTIVATED",
        user: {
          userId: pendingUser.userId,
          email: pendingUser.email,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: new Date("2026-12-14T12:15:00.000Z"),
        },
      }),
    };

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest.fn().mockReturnValue("lock-token-123"),
      hashOtp: jest.fn().mockReturnValue("submitted-hmac-hash"),
      hashToken: jest.fn(),
    };

    verificationStore = {
      storePendingVerification: jest.fn(),
      clearResendCooldown: jest.fn(),
      verifyAndReserveOtp: jest.fn().mockResolvedValue("RESERVED"),
      consumeVerifiedOtp: jest.fn().mockResolvedValue(undefined),
      releaseOtpReservation: jest.fn().mockResolvedValue(undefined),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
      clearPendingVerification: jest.fn(),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new VerifyEmailUseCase(
      userRepository,
      otpService,
      verificationStore,
      logger,
    );
  });

  it("verifies OTP atomically, activates pending user in PostgreSQL, consumes OTP in Redis, and returns result", async () => {
    const result = await useCase.execute({
      email: "  Player@Example.com ",
      otp: " 482910 ",
    });

    expect(userRepository.findForVerificationByEmail).toHaveBeenCalledWith(
      "player@example.com",
    );
    expect(otpService.hashOtp).toHaveBeenCalledWith("482910");
    expect(verificationStore.verifyAndReserveOtp).toHaveBeenCalledWith({
      userId: pendingUser.userId,
      submittedOtpHash: "submitted-hmac-hash",
      lockToken: "lock-token-123",
      lockTtlMs: 10_000,
    });
    expect(userRepository.activatePendingUser).toHaveBeenCalledWith(
      pendingUser.userId,
      expect.any(Date),
    );
    expect(verificationStore.consumeVerifiedOtp).toHaveBeenCalledWith(
      pendingUser.userId,
      "lock-token-123",
    );
    expect(result).toEqual({
      userId: pendingUser.userId,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-14T12:15:00.000Z",
    });
  });

  it("returns 400 OTP_INVALID_OR_EXPIRED when email does not exist (anti-enumeration)", async () => {
    userRepository.findForVerificationByEmail.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ email: "unknown@example.com", otp: "482910" }),
    ).rejects.toThrow(OtpInvalidOrExpiredException);
    expect(verificationStore.verifyAndReserveOtp).not.toHaveBeenCalled();
  });

  it("rejects ACTIVE, BLOCKED, and INACTIVE accounts without touching Redis OTP state", async () => {
    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: new Date(),
    });
    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow(AccountAlreadyVerifiedException);

    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.BLOCKED,
    });
    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow(AccountSuspendedException);

    userRepository.findForVerificationByEmail.mockResolvedValueOnce({
      ...pendingUser,
      status: AccountStatus.INACTIVE,
    });
    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow(AccountInactiveException);

    expect(verificationStore.verifyAndReserveOtp).not.toHaveBeenCalled();
    expect(userRepository.activatePendingUser).not.toHaveBeenCalled();
  });

  it.each(["MISSING", "EXPIRED", "CONSUMED", "MISMATCH"] as const)(
    "throws OtpInvalidOrExpiredException when Redis reservation returns %s",
    async (status) => {
      verificationStore.verifyAndReserveOtp.mockResolvedValueOnce(status);

      await expect(
        useCase.execute({ email: pendingUser.email, otp: "000000" }),
      ).rejects.toThrow(OtpInvalidOrExpiredException);
      expect(userRepository.activatePendingUser).not.toHaveBeenCalled();
      expect(verificationStore.consumeVerifiedOtp).not.toHaveBeenCalled();
    },
  );

  it.each(["ATTEMPT_LIMIT_REACHED", "LIMIT_EXCEEDED"] as const)(
    "throws OtpAttemptLimitExceededException when Redis returns %s",
    async (status) => {
      verificationStore.verifyAndReserveOtp.mockResolvedValueOnce(status);

      await expect(
        useCase.execute({ email: pendingUser.email, otp: "000000" }),
      ).rejects.toThrow(OtpAttemptLimitExceededException);
      expect(userRepository.activatePendingUser).not.toHaveBeenCalled();
    },
  );

  it("handles concurrent IN_PROGRESS checks safely", async () => {
    verificationStore.verifyAndReserveOtp.mockResolvedValueOnce("IN_PROGRESS");
    userRepository.findForVerificationByEmail
      .mockResolvedValueOnce(pendingUser)
      .mockResolvedValueOnce({
        ...pendingUser,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      });

    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow(AccountAlreadyVerifiedException);
  });

  it("releases Redis reservation without burning OTP if PostgreSQL activation fails", async () => {
    const dbError = new Error("PostgreSQL connection reset");
    userRepository.activatePendingUser.mockRejectedValueOnce(dbError);

    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toBe(dbError);

    expect(verificationStore.releaseOtpReservation).toHaveBeenCalledWith(
      pendingUser.userId,
      "lock-token-123",
    );
    expect(verificationStore.consumeVerifiedOtp).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("482910");
  });

  it("releases Redis reservation if PostgreSQL reveals concurrent non-pending state", async () => {
    userRepository.activatePendingUser.mockResolvedValueOnce({
      status: "BLOCKED",
      user: { ...pendingUser, status: AccountStatus.BLOCKED },
    });

    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow(AccountSuspendedException);

    expect(verificationStore.releaseOtpReservation).toHaveBeenCalledWith(
      pendingUser.userId,
      "lock-token-123",
    );
    expect(verificationStore.consumeVerifiedOtp).not.toHaveBeenCalled();
  });

  it("still returns ACTIVE verification result and logs safely if Redis finalization fails after DB commit", async () => {
    verificationStore.consumeVerifiedOtp.mockRejectedValueOnce(
      new Error("Redis ECONNRESET"),
    );

    const result = await useCase.execute({
      email: pendingUser.email,
      otp: "482910",
    });

    expect(result).toEqual({
      userId: pendingUser.userId,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-14T12:15:00.000Z",
    });
    expect(logger.warn).toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("482910");
  });

  it("propagates Redis errors during verifyAndReserveOtp without activating DB", async () => {
    verificationStore.verifyAndReserveOtp.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );

    await expect(
      useCase.execute({ email: pendingUser.email, otp: "482910" }),
    ).rejects.toThrow("Redis unavailable");

    expect(userRepository.activatePendingUser).not.toHaveBeenCalled();
  });
});
