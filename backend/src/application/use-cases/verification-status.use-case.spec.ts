import { AccountStatus } from "../../domain/enums/account-status.enum";
import { VerificationTokenInvalidException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import { VerificationStatusUseCase } from "./verification-status.use-case";

describe("VerificationStatusUseCase", () => {
  let useCase: VerificationStatusUseCase;
  let userRepository: jest.Mocked<IUserRepository>;
  let otpService: jest.Mocked<IOtpService>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let logger: jest.Mocked<IAppLogger>;

  const validToken = "valid_opaque_verification_token_123456";
  const tokenHash = "sha256-token-hash-value";
  const userId = "550e8400-e29b-41d4-a716-446655440000";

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
      findForVerificationById: jest.fn().mockResolvedValue({
        userId,
        email: "player@example.com",
        displayName: "Rahul Menon",
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
      }),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(),
    };

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest.fn(),
      hashOtp: jest.fn(),
      hashToken: jest.fn().mockReturnValue(tokenHash),
    };

    verificationStore = {
      storePendingVerification: jest.fn(),
      clearResendCooldown: jest.fn(),
      verifyAndReserveOtp: jest.fn(),
      consumeVerifiedOtp: jest.fn(),
      releaseOtpReservation: jest.fn(),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn().mockResolvedValue({
        userId,
        resendCooldownUntilMs: Date.now() + 60_000,
      }),
      consumeVerificationStatusToken: jest.fn().mockResolvedValue(true),
      clearPendingVerification: jest.fn(),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new VerificationStatusUseCase(
      userRepository,
      otpService,
      verificationStore,
      logger,
    );
  });

  it("reads Redis token, fetches authoritative DB status, consumes token after DB lookup, and returns status", async () => {
    const cooldownUntil = Date.now() + 45_000;
    verificationStore.getVerificationStatusToken.mockResolvedValueOnce({
      userId,
      resendCooldownUntilMs: cooldownUntil,
    });

    const result = await useCase.execute({
      verificationToken: `  ${validToken} `,
    });

    expect(otpService.hashToken).toHaveBeenCalledWith(validToken);
    expect(verificationStore.getVerificationStatusToken).toHaveBeenCalledWith(
      tokenHash,
    );
    expect(userRepository.findForVerificationById).toHaveBeenCalledWith(userId);
    expect(
      verificationStore.consumeVerificationStatusToken,
    ).toHaveBeenCalledWith(tokenHash);
    expect(
      verificationStore.getVerificationStatusToken.mock.invocationCallOrder[0],
    ).toBeLessThan(
      userRepository.findForVerificationById.mock.invocationCallOrder[0],
    );
    expect(
      userRepository.findForVerificationById.mock.invocationCallOrder[0],
    ).toBeLessThan(
      verificationStore.consumeVerificationStatusToken.mock
        .invocationCallOrder[0],
    );

    expect(result).toEqual({
      status: AccountStatus.PENDING_VERIFICATION,
      isVerified: false,
      emailVerifiedAt: null,
      resendAvailableAt: new Date(cooldownUntil).toISOString(),
    });
    expect(JSON.stringify(result)).not.toContain(validToken);
    expect(JSON.stringify(result)).not.toContain(tokenHash);
    expect(JSON.stringify(result)).not.toContain(userId);
    expect(JSON.stringify(result)).not.toContain("player@example.com");
  });

  it("preserves the verification token when PostgreSQL lookup fails", async () => {
    userRepository.findForVerificationById.mockRejectedValueOnce(
      new Error("PostgreSQL timeout"),
    );

    await expect(
      useCase.execute({ verificationToken: validToken }),
    ).rejects.toThrow("PostgreSQL timeout");

    expect(verificationStore.getVerificationStatusToken).toHaveBeenCalledWith(
      tokenHash,
    );
    expect(
      verificationStore.consumeVerificationStatusToken,
    ).not.toHaveBeenCalled();
  });

  it("resolves ACTIVE account status from PostgreSQL with resendAvailableAt null", async () => {
    const verifiedAt = new Date("2026-12-14T12:45:00.000Z");
    userRepository.findForVerificationById.mockResolvedValueOnce({
      userId,
      email: "player@example.com",
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: verifiedAt,
    });

    const result = await useCase.execute({ verificationToken: validToken });

    expect(result).toEqual({
      status: AccountStatus.ACTIVE,
      isVerified: true,
      emailVerifiedAt: "2026-12-14T12:45:00.000Z",
      resendAvailableAt: null,
    });
    expect(
      verificationStore.consumeVerificationStatusToken,
    ).toHaveBeenCalledWith(tokenHash);
  });

  it("returns 401 when token is expired, missing, or already consumed", async () => {
    verificationStore.getVerificationStatusToken.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ verificationToken: validToken }),
    ).rejects.toThrow(VerificationTokenInvalidException);
    expect(userRepository.findForVerificationById).not.toHaveBeenCalled();
    expect(
      verificationStore.consumeVerificationStatusToken,
    ).not.toHaveBeenCalled();
  });

  it("returns 401 if a concurrent request consumes the token before final consumption", async () => {
    let available = true;
    verificationStore.getVerificationStatusToken.mockImplementation(() => {
      return Promise.resolve(
        available ? { userId, resendCooldownUntilMs: null } : null,
      );
    });
    verificationStore.consumeVerificationStatusToken.mockImplementation(() => {
      if (!available) {
        return Promise.resolve(false);
      }
      available = false;
      return Promise.resolve(true);
    });

    const [resA, resB] = await Promise.allSettled([
      useCase.execute({ verificationToken: validToken }),
      useCase.execute({ verificationToken: validToken }),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === "fulfilled");
    const rejected = [resA, resB].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toBeInstanceOf(
        VerificationTokenInvalidException,
      );
    }
  });

  it.each([
    ["empty string", ""],
    ["whitespace only", "   "],
    ["too short", "short"],
    ["malformed symbols", "bad token with spaces!@#"],
  ])(
    "rejects missing or malformed token (%s) with VerificationTokenInvalidException without hitting Redis",
    async (_label, badToken) => {
      await expect(
        useCase.execute({ verificationToken: badToken }),
      ).rejects.toThrow(VerificationTokenInvalidException);

      expect(otpService.hashToken).not.toHaveBeenCalled();
      expect(
        verificationStore.getVerificationStatusToken,
      ).not.toHaveBeenCalled();
      expect(
        verificationStore.consumeVerificationStatusToken,
      ).not.toHaveBeenCalled();
    },
  );

  it("throws VerificationTokenInvalidException when PostgreSQL user record does not exist", async () => {
    userRepository.findForVerificationById.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ verificationToken: validToken }),
    ).rejects.toThrow(VerificationTokenInvalidException);

    expect(
      verificationStore.consumeVerificationStatusToken,
    ).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(validToken);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(tokenHash);
  });

  it("propagates Redis failures safely on lookup and on final token consumption", async () => {
    verificationStore.getVerificationStatusToken.mockRejectedValueOnce(
      new Error("Redis lookup failed"),
    );

    await expect(
      useCase.execute({ verificationToken: validToken }),
    ).rejects.toThrow("Redis lookup failed");
    expect(userRepository.findForVerificationById).not.toHaveBeenCalled();

    verificationStore.consumeVerificationStatusToken.mockRejectedValueOnce(
      new Error("Redis consume failed"),
    );

    await expect(
      useCase.execute({ verificationToken: validToken }),
    ).rejects.toThrow("Redis consume failed");
  });
});
