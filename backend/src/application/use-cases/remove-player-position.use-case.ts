import type { PlayerPositionEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerPositionNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { RemovePlayerPositionCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Removes a playing position from the authenticated user's own PlayerProfile.
 */
export class RemovePlayerPositionUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: RemovePlayerPositionCommand,
  ): Promise<PlayerPositionEntity[]> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const positionId =
      typeof command.positionId === "string" ? command.positionId.trim() : "";
    if (!positionId) {
      throw new PlayerPositionNotFoundException();
    }

    try {
      return await this.playerProfileRepository.removeOwnPosition({
        userId,
        positionId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to remove player position in PostgreSQL", {
          userId,
          positionId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
