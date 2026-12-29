import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import type { IAdminUserRepository } from "../../domain/repositories/admin-user.repository.interface";
import type {
  AdminReactivateUserCommand,
  AdminReactivateUserResponse,
} from "../dto/admin-users.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Coordinates administrative reactivation of eligible BLOCKED or INACTIVE USER
 * accounts in PostgreSQL while deliberately preserving the Redis revocation
 * watermark so pre-suspension tokens remain unusable.
 */
export class AdminReactivateUserUseCase {
  constructor(
    private readonly adminUserRepository: IAdminUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: AdminReactivateUserCommand,
  ): Promise<AdminReactivateUserResponse> {
    const adminUserId =
      typeof command.adminUserId === "string" ? command.adminUserId.trim() : "";
    const targetUserId =
      typeof command.targetUserId === "string"
        ? command.targetUserId.trim()
        : "";

    if (!adminUserId || !targetUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    let reactivated: {
      userId: string;
      status: AdminReactivateUserResponse["status"];
    };

    try {
      reactivated = await this.adminUserRepository.reactivateUser({
        targetUserId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to reactivate user account in PostgreSQL", {
          targetUserId,
          adminUserId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }

    this.logger.info("Administrator reactivated user account", {
      targetUserId: reactivated.userId,
      adminUserId,
    });

    return {
      userId: reactivated.userId,
      status: reactivated.status,
    };
  }
}
