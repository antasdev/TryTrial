import { VerificationTokenInvalidException } from "../../domain/exceptions/domain.exception";
import { resolveAccountErasureStatus } from "../../domain/policies/account-lifecycle.policy";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type {
  GetAccountErasureStatusCommand,
  GetAccountErasureStatusResult,
} from "../dto/get-account-erasure-status.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IErasureActionTokenStore } from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/;

/**
 * Resolves a scoped erasureActionToken via non-consuming Redis lookup and
 * returns non-sensitive PostgreSQL erasure grace-period status fields.
 */
export class GetAccountErasureStatusUseCase {
  constructor(
    private readonly accountLifecycleRepository: IAccountLifecycleRepository,
    private readonly otpService: IOtpService,
    private readonly erasureActionTokenStore: IErasureActionTokenStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: GetAccountErasureStatusCommand,
  ): Promise<GetAccountErasureStatusResult> {
    const rawToken =
      typeof command.erasureActionToken === "string"
        ? command.erasureActionToken.trim()
        : "";

    if (!OPAQUE_TOKEN_PATTERN.test(rawToken)) {
      throw new VerificationTokenInvalidException();
    }

    const tokenHash = this.otpService.hashToken(rawToken);
    const resolved = await this.erasureActionTokenStore.findToken(tokenHash);
    if (!resolved) {
      throw new VerificationTokenInvalidException();
    }

    let statusRecord;
    try {
      statusRecord =
        await this.accountLifecycleRepository.findErasureStatusByUserId(
          resolved.userId,
        );
    } catch (error) {
      this.logger.error(
        "Failed to retrieve account erasure status from PostgreSQL",
        {
          userId: resolved.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (!statusRecord) {
      this.logger.warn(
        "Erasure action token resolved userId missing from PostgreSQL",
        {
          userId: resolved.userId,
        },
      );
      throw new VerificationTokenInvalidException();
    }

    const erasureStatus = resolveAccountErasureStatus(statusRecord);
    if (!erasureStatus) {
      throw new VerificationTokenInvalidException();
    }

    return {
      erasureStatus,
      erasureRequestedAt: statusRecord.erasureRequestedAt
        ? statusRecord.erasureRequestedAt.toISOString()
        : null,
      erasureScheduledAt: statusRecord.erasureScheduledAt
        ? statusRecord.erasureScheduledAt.toISOString()
        : null,
      erasureCancelledAt: statusRecord.erasureCancelledAt
        ? statusRecord.erasureCancelledAt.toISOString()
        : null,
      erasureCompletedAt: statusRecord.erasureCompletedAt
        ? statusRecord.erasureCompletedAt.toISOString()
        : null,
    };
  }
}
