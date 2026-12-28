import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type {
  DeactivateOwnAccountCommand,
  DeactivateOwnAccountResult,
} from "../dto/deactivate-own-account.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

/**
 * Coordinates soft deactivation of the authenticated user's own account in
 * PostgreSQL followed by full Redis refresh-session and access-token revocation.
 */
export class DeactivateOwnAccountUseCase {
  constructor(
    private readonly accountLifecycleRepository: IAccountLifecycleRepository,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly tokenService: ITokenService,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: DeactivateOwnAccountCommand,
  ): Promise<DeactivateOwnAccountResult> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    let deactivatedStatus: DeactivateOwnAccountResult["status"];
    try {
      const outcome =
        await this.accountLifecycleRepository.deactivateOwnAccount(userId);
      deactivatedStatus = outcome.status;
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to deactivate user account in PostgreSQL", {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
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
        "Failed to revoke user sessions in Redis after account deactivation",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    return { status: deactivatedStatus };
  }
}
