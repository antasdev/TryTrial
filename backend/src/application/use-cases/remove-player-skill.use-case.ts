import type { PlayerSkillEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerSkillNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { RemovePlayerSkillCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Removes a football skill association from the authenticated user's PlayerProfile.
 */
export class RemovePlayerSkillUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: RemovePlayerSkillCommand,
  ): Promise<PlayerSkillEntity[]> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const skillId =
      typeof command.skillId === "string" ? command.skillId.trim() : "";
    if (!skillId) {
      throw new PlayerSkillNotFoundException();
    }

    try {
      return await this.playerProfileRepository.removeOwnSkill({
        userId,
        skillId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to remove player skill in PostgreSQL", {
          userId,
          skillId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
