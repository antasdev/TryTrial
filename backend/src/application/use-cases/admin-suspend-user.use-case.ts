import {
  AccessTokenUnauthorizedException,
  AdminSessionRevocationUnavailableException,
  DomainException,
  ForbiddenActionException,
} from "../../domain/exceptions/domain.exception";
import type { IAdminUserRepository } from "../../domain/repositories/admin-user.repository.interface";
import type {
  AdminSuspendUserCommand,
  AdminSuspendUserResponse,
} from "../dto/admin-users.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

/**
 * Coordinates administrative suspension of eligible USER accounts in PostgreSQL
 * followed by full Redis refresh-session deletion and access-token revocation.
 */
export class AdminSuspendUserUseCase {
  constructor(
    private readonly adminUserRepository: IAdminUserRepository,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly tokenService: ITokenService,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: AdminSuspendUserCommand,
  ): Promise<AdminSuspendUserResponse> {
    const adminUserId =
      typeof command.adminUserId === "string" ? command.adminUserId.trim() : "";
    const targetUserId =
      typeof command.targetUserId === "string"
        ? command.targetUserId.trim()
        : "";

    if (!adminUserId || !targetUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    if (targetUserId === adminUserId) {
      throw new ForbiddenActionException(
        "Administrators cannot suspend their own account.",
      );
    }

    const normalizedReason =
      typeof command.reason === "string" && command.reason.trim().length > 0
        ? command.reason.trim()
        : undefined;

    let suspended: {
      userId: string;
      status: AdminSuspendUserResponse["status"];
      blockedAt: Date;
      blockedBy: string;
    };

    try {
      suspended = await this.adminUserRepository.suspendUser({
        targetUserId,
        adminUserId,
        blockedAt: new Date(),
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to suspend user account in PostgreSQL", {
          targetUserId,
          adminUserId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }

    try {
      await this.authSessionStore.revokeAllUserSessions({
        userId: suspended.userId,
        accessRevocationTtlSeconds:
          this.tokenService.getAccessTokenTtlSeconds(),
      });
    } catch (error) {
      this.logger.error(
        "Failed to revoke target user sessions in Redis after PostgreSQL suspension commit",
        {
          targetUserId: suspended.userId,
          adminUserId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw new AdminSessionRevocationUnavailableException();
    }

    this.logger.info("Administrator suspended user account", {
      targetUserId: suspended.userId,
      adminUserId,
      ...(normalizedReason ? { reason: normalizedReason } : {}),
    });

    return {
      userId: suspended.userId,
      status: suspended.status,
      blockedAt: suspended.blockedAt.toISOString(),
      blockedBy: suspended.blockedBy,
    };
  }
}
