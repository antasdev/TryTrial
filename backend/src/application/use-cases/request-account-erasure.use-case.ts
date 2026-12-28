import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import { computeErasureScheduledAt } from "../../domain/policies/account-lifecycle.policy";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type {
  RequestAccountErasureCommand,
  RequestAccountErasureResult,
} from "../dto/request-account-erasure.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import {
  ERASURE_ACTION_TOKEN_TTL_SECONDS,
  type IErasureActionTokenStore,
} from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

/**
 * Initiates a 30-day account erasure grace period in PostgreSQL, then revokes
 * all active sessions and issues a scoped, hashed erasureActionToken in Redis.
 */
export class RequestAccountErasureUseCase {
  constructor(
    private readonly accountLifecycleRepository: IAccountLifecycleRepository,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly tokenService: ITokenService,
    private readonly otpService: IOtpService,
    private readonly erasureActionTokenStore: IErasureActionTokenStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: RequestAccountErasureCommand,
  ): Promise<RequestAccountErasureResult> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const requestedAt = new Date();
    const scheduledAt = computeErasureScheduledAt(requestedAt);

    let persisted: {
      erasureRequestedAt: Date;
      erasureScheduledAt: Date;
      status: RequestAccountErasureResult["status"];
    };
    try {
      persisted =
        await this.accountLifecycleRepository.requestAccountErasure({
          userId,
          requestedAt,
          scheduledAt,
        });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to initiate account erasure request in PostgreSQL",
          {
            userId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
      throw error;
    }

    try {
      await this.authSessionStore.revokeAllUserSessions({
        userId,
        accessRevocationTtlSeconds:
          this.tokenService.getAccessTokenTtlSeconds(),
      });
    } catch (error) {
      this.logger.error(
        "Failed to revoke user sessions in Redis after account erasure request",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    const rawActionToken = this.otpService.generateOpaqueToken();
    const actionTokenHash = this.otpService.hashToken(rawActionToken);

    try {
      await this.erasureActionTokenStore.createToken({
        userId,
        tokenHash: actionTokenHash,
        ttlSeconds: ERASURE_ACTION_TOKEN_TTL_SECONDS,
      });
    } catch (error) {
      this.logger.error(
        "Failed to persist scoped erasureActionToken in Redis after account erasure request",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    return {
      status: persisted.status,
      erasureStatus: "PENDING",
      erasureRequestedAt: persisted.erasureRequestedAt.toISOString(),
      erasureScheduledAt: persisted.erasureScheduledAt.toISOString(),
      erasureActionToken: rawActionToken,
    };
  }
}
