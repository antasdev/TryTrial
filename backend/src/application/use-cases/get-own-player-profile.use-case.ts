import type { PlayerProfileEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { GetOwnPlayerProfileCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves the authenticated user's own PlayerProfile with positions and skills.
 */
export class GetOwnPlayerProfileUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: GetOwnPlayerProfileCommand,
  ): Promise<PlayerProfileEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    let profile: PlayerProfileEntity | null;
    try {
      profile =
        await this.playerProfileRepository.findOwnProfileByUserId(userId);
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to retrieve own player profile from PostgreSQL",
          {
            userId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
      throw error;
    }

    if (!profile) {
      throw new PlayerProfileNotFoundException();
    }

    return profile;
  }
}
