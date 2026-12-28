import { VerificationTokenInvalidException } from "../../domain/exceptions/domain.exception";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IErasureActionTokenStore } from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import { GetAccountErasureStatusUseCase } from "./get-account-erasure-status.use-case";

describe("GetAccountErasureStatusUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const rawToken = "valid_opaque_erasure_action_token_12345";
  const tokenHash = "sha256-erasure-action-token-hash";

  let accountLifecycleRepository: jest.Mocked<IAccountLifecycleRepository>;
  let otpService: jest.Mocked<Pick<IOtpService, "hashToken">>;
  let erasureActionTokenStore: jest.Mocked<IErasureActionTokenStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: GetAccountErasureStatusUseCase;

  beforeEach(() => {
    accountLifecycleRepository = {
      deactivateOwnAccount: jest.fn(),
      requestAccountErasure: jest.fn(),
      findErasureStatusByUserId: jest.fn().mockResolvedValue({
        erasureRequestedAt: new Date("2026-12-07T18:00:00.000Z"),
        erasureScheduledAt: new Date("2027-01-06T18:00:00.000Z"),
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      }),
      cancelAccountErasure: jest.fn(),
    };
    otpService = {
      hashToken: jest.fn().mockReturnValue(tokenHash),
    };
    erasureActionTokenStore = {
      createToken: jest.fn(),
      findToken: jest.fn().mockResolvedValue({ userId }),
      reserveForCancellation: jest.fn(),
      renewReservation: jest.fn(),
      commitReservation: jest.fn(),
      releaseReservation: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new GetAccountErasureStatusUseCase(
      accountLifecycleRepository,
      otpService as unknown as IOtpService,
      erasureActionTokenStore,
      logger,
    );
  });

  it("looks up hashed token non-destructively and returns documented status and timestamps", async () => {
    const first = await useCase.execute({
      erasureActionToken: `  ${rawToken}  `,
    });
    const second = await useCase.execute({
      erasureActionToken: rawToken,
    });

    expect(otpService.hashToken).toHaveBeenCalledWith(rawToken);
    expect(erasureActionTokenStore.findToken).toHaveBeenCalledWith(tokenHash);
    expect(
      accountLifecycleRepository.findErasureStatusByUserId,
    ).toHaveBeenCalledWith(userId);
    expect(erasureActionTokenStore.reserveForCancellation).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.commitReservation).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.releaseReservation).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.createToken).not.toHaveBeenCalled();

    expect(first).toEqual({
      erasureStatus: "PENDING",
      erasureRequestedAt: "2026-12-07T18:00:00.000Z",
      erasureScheduledAt: "2027-01-06T18:00:00.000Z",
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });
    expect(second).toEqual(first);
  });

  it("returns CANCELLED and COMPLETED statuses accurately", async () => {
    accountLifecycleRepository.findErasureStatusByUserId.mockResolvedValueOnce({
      erasureRequestedAt: new Date("2026-12-07T18:00:00.000Z"),
      erasureScheduledAt: null,
      erasureCancelledAt: new Date("2026-12-08T10:00:00.000Z"),
      erasureCompletedAt: null,
    });

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).resolves.toEqual({
      erasureStatus: "CANCELLED",
      erasureRequestedAt: "2026-12-07T18:00:00.000Z",
      erasureScheduledAt: null,
      erasureCancelledAt: "2026-12-08T10:00:00.000Z",
      erasureCompletedAt: null,
    });

    accountLifecycleRepository.findErasureStatusByUserId.mockResolvedValueOnce({
      erasureRequestedAt: new Date("2026-12-07T18:00:00.000Z"),
      erasureScheduledAt: new Date("2027-01-06T18:00:00.000Z"),
      erasureCancelledAt: null,
      erasureCompletedAt: new Date("2027-01-06T19:00:00.000Z"),
    });

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).resolves.toEqual({
      erasureStatus: "COMPLETED",
      erasureRequestedAt: "2026-12-07T18:00:00.000Z",
      erasureScheduledAt: "2027-01-06T18:00:00.000Z",
      erasureCancelledAt: null,
      erasureCompletedAt: "2027-01-06T19:00:00.000Z",
    });
  });

  it("throws VerificationTokenInvalidException for malformed, missing, or expired tokens", async () => {
    await expect(
      useCase.execute({ erasureActionToken: "short" }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
    expect(otpService.hashToken).not.toHaveBeenCalled();

    erasureActionTokenStore.findToken.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
  });

  it("handles missing associated user or absent erasure state safely without logging token secrets", async () => {
    accountLifecycleRepository.findErasureStatusByUserId.mockResolvedValueOnce(
      null,
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);

    expect(logger.warn).toHaveBeenCalledWith(
      "Erasure action token resolved userId missing from PostgreSQL",
      { userId },
    );

    const warnPayload = JSON.stringify(logger.warn.mock.calls);
    expect(warnPayload).not.toContain(rawToken);
    expect(warnPayload).not.toContain(tokenHash);

    accountLifecycleRepository.findErasureStatusByUserId.mockResolvedValueOnce({
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });
    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
  });

  it("logs sanitized context without exposing tokens or internal details on database failure", async () => {
    const dbError = new Error("PostgreSQL connection error");
    accountLifecycleRepository.findErasureStatusByUserId.mockRejectedValueOnce(
      dbError,
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBe(dbError);

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to retrieve account erasure status from PostgreSQL",
      { userId, errorName: "Error" },
    );
    const errorPayload = JSON.stringify(logger.error.mock.calls);
    expect(errorPayload).not.toContain(rawToken);
    expect(errorPayload).not.toContain(tokenHash);
  });
});
