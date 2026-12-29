import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountInactiveException,
  AccountSuspendedException,
  PasswordResetFinalizationException,
  PasswordResetTokenInvalidException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { IPasswordResetStore } from "../interfaces/password-reset-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { ResetPasswordUseCase } from "./reset-password.use-case";

describe("ResetPasswordUseCase", () => {
  let userRepository: jest.Mocked<IUserRepository>;
  let otpService: jest.Mocked<IOtpService>;
  let passwordHasher: jest.Mocked<IPasswordHasher>;
  let passwordResetStore: jest.Mocked<IPasswordResetStore>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let tokenService: jest.Mocked<ITokenService>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: ResetPasswordUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const validToken = "valid_opaque_reset_token_123456";
  const newPassword = "NewStrongPassword!123";

  const activeUser = {
    userId,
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
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn().mockResolvedValue(activeUser),
      updatePasswordHash: jest.fn().mockResolvedValue(true),
      activatePendingUser: jest.fn(),
    };

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest.fn().mockReturnValue("lock-token-xyz"),
      hashOtp: jest.fn(),
      hashToken: jest.fn().mockReturnValue("sha256:reset-token-hash"),
    };

    passwordHasher = {
      hash: jest.fn().mockResolvedValue("$argon2id$v=19$m=65536$new-hash"),
      verify: jest.fn(),
    };

    passwordResetStore = {
      checkAndRecordCooldown: jest.fn(),
      issueResetToken: jest.fn(),
      rollbackIssuedToken: jest.fn(),
      reserveResetToken: jest.fn().mockResolvedValue({
        status: "RESERVED",
        userId,
      }),
      confirmResetTokenReservation: jest.fn().mockResolvedValue(true),
      releaseResetTokenReservation: jest.fn().mockResolvedValue(undefined),
      consumeResetToken: jest.fn().mockResolvedValue(true),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn(),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
      isUserRevoked: jest.fn(),
    };

    tokenService = {
      issueAuthTokens: jest.fn(),
      rotateAuthTokens: jest.fn(),
      verifyAccessToken: jest.fn(),
      verifyRefreshToken: jest.fn(),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new ResetPasswordUseCase(
      userRepository,
      otpService,
      passwordHasher,
      passwordResetStore,
      authSessionStore,
      tokenService,
      logger,
    );
  });

  it("reserves token, revokes all sessions & access tokens before DB update, hashes via Argon2, updates DB, and consumes token", async () => {
    const callOrder: string[] = [];

    passwordResetStore.reserveResetToken.mockImplementation(() => {
      callOrder.push("reserve");
      return Promise.resolve({ status: "RESERVED", userId });
    });
    authSessionStore.revokeAllUserSessions.mockImplementation(() => {
      callOrder.push("revokeSessions");
      return Promise.resolve();
    });
    passwordHasher.hash.mockImplementation(() => {
      callOrder.push("hashPassword");
      return Promise.resolve("$argon2id$new");
    });
    passwordResetStore.confirmResetTokenReservation.mockImplementation(() => {
      callOrder.push("confirmReservation");
      return Promise.resolve(true);
    });
    userRepository.updatePasswordHash.mockImplementation(() => {
      callOrder.push("updateDb");
      return Promise.resolve(true);
    });
    passwordResetStore.consumeResetToken.mockImplementation(() => {
      callOrder.push("consumeToken");
      return Promise.resolve(true);
    });

    const result = await useCase.execute({
      token: validToken,
      newPassword,
    });

    expect(result).toEqual({
      passwordReset: true,
      message:
        "Your password has been reset. Please sign in with your new password.",
    });
    expect(callOrder).toEqual([
      "reserve",
      "revokeSessions",
      "hashPassword",
      "confirmReservation",
      "updateDb",
      "revokeSessions",
      "consumeToken",
    ]);
    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId,
      accessRevocationTtlSeconds: 900,
    });
    expect(passwordHasher.hash).toHaveBeenCalledWith(newPassword);
    expect(userRepository.updatePasswordHash).toHaveBeenCalledWith(
      userId,
      "$argon2id$new",
    );
    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).not.toHaveBeenCalled();

    const allLogs = JSON.stringify([
      logger.info.mock.calls,
      logger.warn.mock.calls,
      logger.error.mock.calls,
    ]);
    expect(allLogs).not.toContain(validToken);
    expect(allLogs).not.toContain(newPassword);
  });

  it("rejects malformed, missing, expired, consumed, or in-progress tokens", async () => {
    await expect(
      useCase.execute({ token: "short", newPassword }),
    ).rejects.toBeInstanceOf(PasswordResetTokenInvalidException);
    expect(passwordResetStore.reserveResetToken).not.toHaveBeenCalled();

    for (const status of [
      "MISSING",
      "EXPIRED",
      "CONSUMED",
      "IN_PROGRESS",
    ] as const) {
      passwordResetStore.reserveResetToken.mockResolvedValueOnce({ status });
      await expect(
        useCase.execute({ token: validToken, newPassword }),
      ).rejects.toBeInstanceOf(PasswordResetTokenInvalidException);
    }
  });

  it("releases reservation so valid token is preserved when PostgreSQL fails before updating password", async () => {
    userRepository.updatePasswordHash.mockRejectedValueOnce(
      new Error("PostgreSQL connection dropped"),
    );

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toThrow("PostgreSQL connection dropped");

    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).toHaveBeenCalledWith("sha256:reset-token-hash", "lock-token-xyz");
    expect(passwordResetStore.consumeResetToken).not.toHaveBeenCalled();
  });

  it("releases reservation when user is blocked or inactive", async () => {
    userRepository.findForPasswordResetById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.BLOCKED,
    });

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toBeInstanceOf(AccountSuspendedException);
    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).toHaveBeenCalledTimes(1);

    userRepository.findForPasswordResetById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.INACTIVE,
    });

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toBeInstanceOf(AccountInactiveException);
    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).toHaveBeenCalledTimes(2);
  });

  it("NEVER releases reservation and fails with 503 if Redis fails to consume token after DB password update succeeds", async () => {
    passwordResetStore.consumeResetToken.mockRejectedValue(
      new Error("Redis unavailable"),
    );

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toBeInstanceOf(PasswordResetFinalizationException);

    // Retried once before failing
    expect(passwordResetStore.consumeResetToken).toHaveBeenCalledTimes(2);
    // Critical: must NOT release reservation back to PENDING
    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(validToken);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(newPassword);
  });

  it("aborts cleanly before updating DB when reset token is superseded during Argon2 hashing", async () => {
    passwordResetStore.confirmResetTokenReservation.mockResolvedValueOnce(
      false,
    );

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toBeInstanceOf(PasswordResetTokenInvalidException);

    expect(userRepository.updatePasswordHash).not.toHaveBeenCalled();
    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).toHaveBeenCalledWith("sha256:reset-token-hash", "lock-token-xyz");
    expect(passwordResetStore.consumeResetToken).not.toHaveBeenCalled();
  });

  it("NEVER releases reservation and fails with 503 if post-commit revocation fails after DB password update", async () => {
    authSessionStore.revokeAllUserSessions
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Redis outage"));

    await expect(
      useCase.execute({ token: validToken, newPassword }),
    ).rejects.toBeInstanceOf(PasswordResetFinalizationException);

    expect(
      passwordResetStore.releaseResetTokenReservation,
    ).not.toHaveBeenCalled();
    expect(passwordResetStore.consumeResetToken).not.toHaveBeenCalled();
  });
});
