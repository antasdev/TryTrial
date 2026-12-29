import type { PublicPlayerProfileEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { GetPublicPlayerProfileCommand } from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves an eligible, discoverable public football PlayerProfile while
 * enforcing ACTIVE user status and bidirectional UserBlock privacy.
 */
export class GetPublicPlayerProfileUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: GetPublicPlayerProfileCommand,
  ): Promise<PublicPlayerProfileEntity> {
    const requesterUserId =
      typeof command.requesterUserId === "string"
        ? command.requesterUserId.trim()
        : "";
    if (!requesterUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    const targetUserId =
      typeof command.targetUserId === "string"
        ? command.targetUserId.trim()
        : "";
    if (!targetUserId) {
      throw new PlayerProfileNotFoundException();
    }

    let profile: PublicPlayerProfileEntity | null;
    try {
      profile = await this.playerProfileRepository.findPublicPlayerProfile({
        requesterUserId,
        targetUserId,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to retrieve public player profile from PostgreSQL",
          {
            requesterUserId,
            targetUserId,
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
