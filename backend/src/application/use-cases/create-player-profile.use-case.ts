import type { PlayerProfileEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import {
  assertValidExperienceYears,
  assertValidInitialPositions,
  assertValidKeralaDistrict,
  assertValidUniqueIds,
} from "../../domain/policies/player-profile.policy";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { CreatePlayerProfileCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Creates the authenticated user's single optional football PlayerProfile.
 */
export class CreatePlayerProfileUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: CreatePlayerProfileCommand,
  ): Promise<PlayerProfileEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const experienceYears =
      command.experienceYears !== undefined ? command.experienceYears : null;
    const district = command.district !== undefined ? command.district : null;
    const isDiscoverable = command.isDiscoverable ?? true;
    const positions = (command.positions ?? []).map((item) => ({
      positionId: item.positionId.trim(),
      isPrimary: item.isPrimary ?? false,
    }));
    const skillIds = (command.skillIds ?? []).map((id) => id.trim());

    assertValidExperienceYears(experienceYears);
    assertValidKeralaDistrict(district);
    assertValidInitialPositions(positions);
    assertValidUniqueIds(skillIds, "skillIds");

    try {
      return await this.playerProfileRepository.createProfile({
        userId,
        experienceYears,
        district,
        isDiscoverable,
        positions,
        skillIds,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to create player profile in PostgreSQL", {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
