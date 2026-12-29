import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type {
  UpdatePlayerVisibilityCommand,
  UpdatePlayerVisibilityResult,
} from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Updates discovery visibility (isDiscoverable) on the user's PlayerProfile.
 */
export class UpdatePlayerVisibilityUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: UpdatePlayerVisibilityCommand,
  ): Promise<UpdatePlayerVisibilityResult> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    let updated: { isDiscoverable: boolean } | null;
    try {
      updated = await this.playerProfileRepository.updateVisibilityByUserId(
        userId,
        command.isDiscoverable,
      );
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to update player visibility in PostgreSQL",
          {
            userId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
      throw error;
    }

    if (!updated) {
      throw new PlayerProfileNotFoundException();
    }

    return updated;
  }
}
