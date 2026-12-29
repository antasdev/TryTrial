import {
  AccessTokenUnauthorizedException,
  BlockRelationshipNotFoundException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type {
  UnblockUserCommand,
  UnblockUserResult,
} from "../dto/user-block.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Removes only the directional user-to-user block owned by the authenticated user.
 */
export class UnblockUserUseCase {
  constructor(
    private readonly userBlockRepository: IUserBlockRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: UnblockUserCommand): Promise<UnblockUserResult> {
    const blockerUserId =
      typeof command.blockerUserId === "string"
        ? command.blockerUserId.trim()
        : "";
    if (!blockerUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    const blockedUserId =
      typeof command.blockedUserId === "string"
        ? command.blockedUserId.trim()
        : "";

    if (!blockedUserId || blockedUserId === blockerUserId) {
      throw new BlockRelationshipNotFoundException();
    }

    try {
      return await this.userBlockRepository.deleteBlock({
        blockerUserId,
        blockedUserId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to delete user block in PostgreSQL", {
          blockerUserId,
          blockedUserId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
