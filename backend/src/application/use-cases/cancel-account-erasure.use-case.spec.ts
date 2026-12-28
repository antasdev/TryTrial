import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  ErasureCancellationExpiredException,
  ErasureCancellationFinalizationException,
  VerificationTokenInvalidException,
} from "../../domain/exceptions/domain.exception";
import type {
  CancelAccountErasureInput,
  IAccountLifecycleRepository,
} from "../../domain/repositories/account-lifecycle.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import {
  DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
  type IErasureActionTokenStore,
} from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import { CancelAccountErasureUseCase } from "./cancel-account-erasure.use-case";

describe("CancelAccountErasureUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const rawToken = "valid_opaque_erasure_cancel_token_123";
  const tokenHash = "sha256-erasure-cancel-token-hash";
  const lockToken = "opaque-lock-token-123456";

  let accountLifecycleRepository: jest.Mocked<IAccountLifecycleRepository>;
  let otpService: jest.Mocked<
    Pick<IOtpService, "hashToken" | "generateOpaqueToken">
  >;
  let erasureActionTokenStore: jest.Mocked<IErasureActionTokenStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: CancelAccountErasureUseCase;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-12-28T10:00:00.000Z") });

    accountLifecycleRepository = {
      deactivateOwnAccount: jest.fn(),
      requestAccountErasure: jest.fn(),
      findErasureStatusByUserId: jest.fn(),
      cancelAccountErasure: jest.fn().mockResolvedValue({
        userId,
        accountStatus: AccountStatus.ACTIVE,
        erasureCancelledAt: new Date("2026-12-28T10:00:00.000Z"),
      }),
    };
    otpService = {
      hashToken: jest.fn().mockReturnValue(tokenHash),
      generateOpaqueToken: jest.fn().mockReturnValue(lockToken),
    };
    erasureActionTokenStore = {
      createToken: jest.fn(),
      findToken: jest.fn(),
      reserveForCancellation: jest
        .fn()
        .mockResolvedValue({ status: "RESERVED", userId }),
      renewReservation: jest.fn().mockResolvedValue(true),
      commitReservation: jest.fn().mockResolvedValue(true),
      releaseReservation: jest.fn().mockResolvedValue(true),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new CancelAccountErasureUseCase(
      accountLifecycleRepository,
      otpService as unknown as IOtpService,
      erasureActionTokenStore,
      logger,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reserves token, cancels erasure in PostgreSQL, commits Redis consumption, and returns response", async () => {
    const result = await useCase.execute({
      erasureActionToken: `  ${rawToken}  `,
    });

    expect(otpService.hashToken).toHaveBeenCalledWith(rawToken);
    expect(erasureActionTokenStore.reserveForCancellation).toHaveBeenCalledWith(
      {
        tokenHash,
        lockToken,
        lockTtlMs: DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
      },
    );
    expect(accountLifecycleRepository.cancelAccountErasure).toHaveBeenCalledWith({
      userId,
      cancelledAt: new Date("2026-12-28T10:00:00.000Z"),
      confirmReservation: expect.any(Function) as unknown,
    });
    expect(erasureActionTokenStore.commitReservation).toHaveBeenCalledWith({
      tokenHash,
      lockToken,
    });
    expect(erasureActionTokenStore.releaseReservation).not.toHaveBeenCalled();

    expect(result).toEqual({
      erasureStatus: "CANCELLED",
      erasureCancelledAt: "2026-12-28T10:00:00.000Z",
      accountStatus: AccountStatus.ACTIVE,
    });
  });

  it("preserves BLOCKED accountStatus returned by repository", async () => {
    accountLifecycleRepository.cancelAccountErasure.mockResolvedValueOnce({
      userId,
      accountStatus: AccountStatus.BLOCKED,
      erasureCancelledAt: new Date("2026-12-28T10:00:00.000Z"),
    });

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).resolves.toEqual({
      erasureStatus: "CANCELLED",
      erasureCancelledAt: "2026-12-28T10:00:00.000Z",
      accountStatus: AccountStatus.BLOCKED,
    });
  });

  it("rejects malformed tokens or non-RESERVED outcomes without touching PostgreSQL", async () => {
    await expect(
      useCase.execute({ erasureActionToken: "short" }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
    expect(otpService.hashToken).not.toHaveBeenCalled();

    for (const status of ["MISSING", "EXPIRED", "IN_PROGRESS"] as const) {
      erasureActionTokenStore.reserveForCancellation.mockResolvedValueOnce({
        status,
      });

      await expect(
        useCase.execute({ erasureActionToken: rawToken }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
      expect(
        accountLifecycleRepository.cancelAccountErasure,
      ).not.toHaveBeenCalled();
    }
  });

  it("releases Redis reservation and does not commit when PostgreSQL fails or rejects", async () => {
    accountLifecycleRepository.cancelAccountErasure.mockRejectedValueOnce(
      new ErasureCancellationExpiredException(),
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);

    expect(erasureActionTokenStore.releaseReservation).toHaveBeenCalledWith({
      tokenHash,
      lockToken,
    });
    expect(erasureActionTokenStore.commitReservation).not.toHaveBeenCalled();

    const dbError = new Error("DB transient timeout");
    accountLifecycleRepository.cancelAccountErasure.mockRejectedValueOnce(
      dbError,
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBe(dbError);

    expect(erasureActionTokenStore.releaseReservation).toHaveBeenCalledTimes(2);
    expect(erasureActionTokenStore.commitReservation).not.toHaveBeenCalled();

    const logText = JSON.stringify(logger.error.mock.calls);
    expect(logText).not.toContain(rawToken);
    expect(logText).not.toContain(tokenHash);
    expect(logText).not.toContain(lockToken);
  });

  it("still propagates original DB error even if reservation release throws", async () => {
    const dbError = new Error("DB outage");
    accountLifecycleRepository.cancelAccountErasure.mockRejectedValueOnce(
      dbError,
    );
    erasureActionTokenStore.releaseReservation.mockRejectedValueOnce(
      new Error("Redis release failed"),
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBe(dbError);
    expect(logger.warn).toHaveBeenCalled();
  });

  it("handles post-commit Redis consumption failure or lease loss with 503 SERVICE_UNAVAILABLE without misleading 200 OK", async () => {
    erasureActionTokenStore.commitReservation.mockResolvedValueOnce(false);

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(ErasureCancellationFinalizationException);

    erasureActionTokenStore.commitReservation
      .mockRejectedValueOnce(new Error("Redis timeout 1"))
      .mockRejectedValueOnce(new Error("Redis timeout 2"));

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(ErasureCancellationFinalizationException);

    expect(erasureActionTokenStore.commitReservation).toHaveBeenCalledTimes(3);

    const allLogs =
      JSON.stringify(logger.error.mock.calls) +
      JSON.stringify(logger.warn.mock.calls);
    expect(allLogs).not.toContain(rawToken);
    expect(allLogs).not.toContain(tokenHash);
    expect(allLogs).not.toContain(lockToken);
  });

  it("renews lease via heartbeat during slow DB transaction and stops heartbeat cleanly afterward", async () => {
    const delayedUseCase = new CancelAccountErasureUseCase(
      accountLifecycleRepository,
      otpService as unknown as IOtpService,
      erasureActionTokenStore,
      logger,
      { lockTtlMs: 300, lockRenewalIntervalMs: 50 },
    );

    accountLifecycleRepository.cancelAccountErasure.mockImplementationOnce(
      async (input: CancelAccountErasureInput) => {
        await jest.advanceTimersByTimeAsync(120);
        const owned = input.confirmReservation
          ? await input.confirmReservation()
          : true;
        expect(owned).toBe(true);
        return {
          userId: input.userId,
          accountStatus: AccountStatus.ACTIVE,
          erasureCancelledAt: input.cancelledAt,
        };
      },
    );

    await expect(
      delayedUseCase.execute({ erasureActionToken: rawToken }),
    ).resolves.toMatchObject({
      erasureStatus: "CANCELLED",
      accountStatus: AccountStatus.ACTIVE,
    });

    // At least two heartbeat ticks + final pre-commit confirmReservation
    const callsAfterExecution =
      erasureActionTokenStore.renewReservation.mock.calls.length;
    expect(callsAfterExecution).toBeGreaterThanOrEqual(3);

    // Heartbeat must remain stopped after completion
    await jest.advanceTimersByTimeAsync(200);
    expect(erasureActionTokenStore.renewReservation).toHaveBeenCalledTimes(
      callsAfterExecution,
    );
  });

  it("aborts cleanly before DB mutation when confirmReservation detects lost lease", async () => {
    erasureActionTokenStore.renewReservation.mockResolvedValue(false);
    accountLifecycleRepository.cancelAccountErasure.mockImplementationOnce(
      async (input: CancelAccountErasureInput) => {
        if (input.confirmReservation) {
          const stillOwned = await input.confirmReservation();
          if (!stillOwned) {
            throw new VerificationTokenInvalidException();
          }
        }
        return {
          userId: input.userId,
          accountStatus: AccountStatus.ACTIVE,
          erasureCancelledAt: input.cancelledAt,
        };
      },
    );

    await expect(
      useCase.execute({ erasureActionToken: rawToken }),
    ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
    expect(erasureActionTokenStore.commitReservation).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.releaseReservation).toHaveBeenCalledWith({
      tokenHash,
      lockToken,
    });
  });
});
