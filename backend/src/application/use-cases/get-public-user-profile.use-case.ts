import {
  AccessTokenUnauthorizedException,
  DomainException,
  ForbiddenActionException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type {
  IUserRepository,
  PublicUserProfileRecord,
} from "../../domain/repositories/user.repository.interface";
import type { GetPublicUserProfileCommand } from "../dto/get-public-user-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves another active user's public general UserProfile while enforcing
 * directional UserBlock authorization and remaining independent of PlayerProfile.
 */
export class GetPublicUserProfileUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly userBlockRepository: IUserBlockRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: GetPublicUserProfileCommand,
  ): Promise<PublicUserProfileRecord> {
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
      throw new UserNotFoundException();
    }

    let profile: PublicUserProfileRecord | null;
    try {
      profile =
        await this.userRepository.findPublicProfileByUserId(targetUserId);
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to retrieve public user profile from PostgreSQL",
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
      throw new UserNotFoundException();
    }

    if (requesterUserId !== targetUserId) {
      let isBlockedByTarget: boolean;
      try {
        isBlockedByTarget = await this.userBlockRepository.isBlockedBy({
          blockerUserId: targetUserId,
          blockedUserId: requesterUserId,
        });
      } catch (error) {
        if (!(error instanceof DomainException)) {
          this.logger.error(
            "Failed to verify user-block authorization for public profile lookup",
            {
              requesterUserId,
              targetUserId,
              errorName: error instanceof Error ? error.name : "UnknownError",
            },
          );
        }
        throw error;
      }

      if (isBlockedByTarget) {
        throw new ForbiddenActionException(
          "You cannot view this user's profile.",
        );
      }
    }

    return profile;
  }
}
