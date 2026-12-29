import type { PlayerPositionEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PositionNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { AddPlayerPositionCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Adds a playing position to the authenticated user's PlayerProfile and
 * atomically replaces any previous primary position when isPrimary is true.
 */
export class AddPlayerPositionUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: AddPlayerPositionCommand,
  ): Promise<PlayerPositionEntity[]> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const positionId =
      typeof command.positionId === "string" ? command.positionId.trim() : "";
    if (!positionId) {
      throw new PositionNotFoundException();
    }

    const isPrimary = command.isPrimary ?? false;

    try {
      return await this.playerProfileRepository.addOwnPosition({
        userId,
        positionId,
        isPrimary,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to add player position in PostgreSQL", {
          userId,
          positionId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
