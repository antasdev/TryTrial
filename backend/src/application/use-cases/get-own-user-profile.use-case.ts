import type { UserProfileEntity } from "../../domain/entities/user.entity";
import {
  AccessTokenUnauthorizedException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { GetOwnUserProfileCommand } from "../dto/get-own-user-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves the authenticated user's own UserProfileEntity from PostgreSQL
 * while preserving fail-closed unauthorized and missing-profile semantics.
 */
export class GetOwnUserProfileUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: GetOwnUserProfileCommand): Promise<UserProfileEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    let profile: UserProfileEntity | null;
    try {
      profile = await this.userRepository.findOwnProfileByUserId(userId);
    } catch (error) {
      this.logger.error(
        "Failed to retrieve authenticated user's profile from PostgreSQL",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (!profile) {
      throw new UserProfileNotFoundException();
    }

    return profile;
  }
}
