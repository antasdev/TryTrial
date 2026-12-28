import {
  DomainException,
  ErasureCancellationFinalizationException,
  VerificationTokenInvalidException,
} from "../../domain/exceptions/domain.exception";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type {
  CancelAccountErasureCommand,
  CancelAccountErasureResult,
} from "../dto/cancel-account-erasure.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import {
  DEFAULT_ERASURE_ACTION_LOCK_RENEWAL_INTERVAL_MS,
  DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
  type IErasureActionTokenStore,
} from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/;
const COMMIT_RETRY_ATTEMPTS = 2;

export interface CancelAccountErasureLeaseOptions {
  lockTtlMs?: number;
  lockRenewalIntervalMs?: number;
}

/**
 * Cancels a pending account erasure during the 30-day grace period using
 * two-phase Redis token reservation, active lease renewal, pre-commit lease
 * ownership verification inside the row-locked PostgreSQL transaction, and
 * atomic post-commit token consumption.
 */
export class CancelAccountErasureUseCase {
  readonly #lockTtlMs: number;
  readonly #lockRenewalIntervalMs: number;

  constructor(
    private readonly accountLifecycleRepository: IAccountLifecycleRepository,
    private readonly otpService: IOtpService,
    private readonly erasureActionTokenStore: IErasureActionTokenStore,
    private readonly logger: IAppLogger,
    options?: CancelAccountErasureLeaseOptions,
  ) {
    this.#lockTtlMs =
      options?.lockTtlMs ?? DEFAULT_ERASURE_ACTION_LOCK_TTL_MS;
    this.#lockRenewalIntervalMs =
      options?.lockRenewalIntervalMs ??
      DEFAULT_ERASURE_ACTION_LOCK_RENEWAL_INTERVAL_MS;
  }

  async execute(
    command: CancelAccountErasureCommand,
  ): Promise<CancelAccountErasureResult> {
    const rawToken =
      typeof command.erasureActionToken === "string"
        ? command.erasureActionToken.trim()
        : "";

    if (!OPAQUE_TOKEN_PATTERN.test(rawToken)) {
      throw new VerificationTokenInvalidException();
    }

    const tokenHash = this.otpService.hashToken(rawToken);
    const lockToken = this.otpService.generateOpaqueToken();

    const reservation =
      await this.erasureActionTokenStore.reserveForCancellation({
        tokenHash,
        lockToken,
        lockTtlMs: this.#lockTtlMs,
      });

    if (reservation.status !== "RESERVED") {
      throw new VerificationTokenInvalidException();
    }

    const { userId } = reservation;
    let cancelled: {
      accountStatus: CancelAccountErasureResult["accountStatus"];
      erasureCancelledAt: Date;
    };

    const stopHeartbeat = this.startReservationHeartbeat(
      tokenHash,
      lockToken,
      userId,
    );

    try {
      cancelled = await this.accountLifecycleRepository.cancelAccountErasure({
        userId,
        cancelledAt: new Date(),
        confirmReservation: () =>
          this.erasureActionTokenStore.renewReservation({
            tokenHash,
            lockToken,
            lockTtlMs: this.#lockTtlMs,
          }),
      });
    } catch (error) {
      stopHeartbeat();
      await this.safeReleaseReservation(tokenHash, lockToken, userId);

      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to cancel account erasure in PostgreSQL", {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }

      throw error;
    } finally {
      stopHeartbeat();
    }

    const committed = await this.commitTokenWithRetry(
      tokenHash,
      lockToken,
      userId,
    );
    if (!committed) {
      throw new ErasureCancellationFinalizationException();
    }

    return {
      erasureStatus: "CANCELLED",
      erasureCancelledAt: cancelled.erasureCancelledAt.toISOString(),
      accountStatus: cancelled.accountStatus,
    };
  }

  private startReservationHeartbeat(
    tokenHash: string,
    lockToken: string,
    userId: string,
  ): () => void {
    let stopped = false;
    let tickInFlight = false;

    const timer = setInterval(() => {
      if (stopped || tickInFlight) {
        return;
      }

      tickInFlight = true;
      void this.erasureActionTokenStore
        .renewReservation({
          tokenHash,
          lockToken,
          lockTtlMs: this.#lockTtlMs,
        })
        .then((renewed) => {
          if (!renewed) {
            stopped = true;
            clearInterval(timer);
          }
        })
        .catch((error: unknown) => {
          this.logger.warn(
            "Failed to renew Redis erasure action token reservation lease during cancellation",
            {
              userId,
              errorName: error instanceof Error ? error.name : "UnknownError",
            },
          );
        })
        .finally(() => {
          tickInFlight = false;
        });
    }, this.#lockRenewalIntervalMs);

    if (typeof timer.unref === "function") {
      timer.unref();
    }

    return () => {
      if (stopped) {
        return;
      }
      stopped = true;
      clearInterval(timer);
    };
  }

  private async commitTokenWithRetry(
    tokenHash: string,
    lockToken: string,
    userId: string,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= COMMIT_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const committed = await this.erasureActionTokenStore.commitReservation({
          tokenHash,
          lockToken,
        });
        if (committed) {
          return true;
        }
        this.logger.warn(
          "Erasure action token commit returned false after PostgreSQL cancellation commit",
          { userId, attempt },
        );
        return false;
      } catch (error) {
        this.logger.error(
          "Failed to commit erasure action token reservation after PostgreSQL cancellation",
          {
            userId,
            attempt,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
    }

    return false;
  }

  private async safeReleaseReservation(
    tokenHash: string,
    lockToken: string,
    userId: string,
  ): Promise<void> {
    try {
      await this.erasureActionTokenStore.releaseReservation({
        tokenHash,
        lockToken,
      });
    } catch (releaseError) {
      this.logger.warn(
        "Failed to release Redis erasure action token reservation after PostgreSQL cancellation failure",
        {
          userId,
          errorName:
            releaseError instanceof Error ? releaseError.name : "UnknownError",
        },
      );
    }
  }
}
