import type { PlayerProfileEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerProfileNotFoundException,
  PlayerProfileValidationException,
} from "../../domain/exceptions/domain.exception";
import {
  assertValidExperienceYears,
  assertValidKeralaDistrict,
} from "../../domain/policies/player-profile.policy";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { UpdateOwnPlayerProfileCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Updates mutable football profile fields on the authenticated user's own PlayerProfile.
 */
export class UpdateOwnPlayerProfileUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: UpdateOwnPlayerProfileCommand,
  ): Promise<PlayerProfileEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    if (
      command.experienceYears === undefined &&
      command.district === undefined &&
      command.isDiscoverable === undefined
    ) {
      throw new PlayerProfileValidationException(
        "At least one player profile field must be provided.",
      );
    }

    assertValidExperienceYears(command.experienceYears);
    assertValidKeralaDistrict(command.district);

    let updated: PlayerProfileEntity | null;
    try {
      updated = await this.playerProfileRepository.updateOwnProfileByUserId(
        userId,
        {
          ...(command.experienceYears !== undefined
            ? { experienceYears: command.experienceYears }
            : {}),
          ...(command.district !== undefined
            ? { district: command.district }
            : {}),
          ...(command.isDiscoverable !== undefined
            ? { isDiscoverable: command.isDiscoverable }
            : {}),
        },
      );
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to update own player profile in PostgreSQL", {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }

    if (!updated) {
      throw new PlayerProfileNotFoundException();
    }

    return updated;
  }
}
