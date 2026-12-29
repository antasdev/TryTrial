import type { PlayerSkillEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  SkillNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { AddPlayerSkillCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Associates a catalog football skill with the authenticated user's PlayerProfile.
 */
export class AddPlayerSkillUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: AddPlayerSkillCommand): Promise<PlayerSkillEntity[]> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const skillId =
      typeof command.skillId === "string" ? command.skillId.trim() : "";
    if (!skillId) {
      throw new SkillNotFoundException();
    }

    try {
      return await this.playerProfileRepository.addOwnSkill({
        userId,
        skillId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to add player skill in PostgreSQL", {
          userId,
          skillId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
