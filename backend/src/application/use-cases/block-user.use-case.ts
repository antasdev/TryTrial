import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import { assertValidBlockPair } from "../../domain/policies/user-block.policy";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type {
  BlockUserCommand,
  BlockUserResult,
} from "../dto/user-block.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Creates a directional user-to-user block owned by the authenticated user.
 */
export class BlockUserUseCase {
  constructor(
    private readonly userBlockRepository: IUserBlockRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: BlockUserCommand): Promise<BlockUserResult> {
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

    assertValidBlockPair(blockerUserId, blockedUserId);

    try {
      const created = await this.userBlockRepository.createBlock({
        blockerUserId,
        blockedUserId,
      });

      return {
        id: created.id,
        blockedUserId: created.blockedUserId,
        blockedAt: created.blockedAt.toISOString(),
      };
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to create user block in PostgreSQL", {
          blockerUserId,
          blockedUserId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
