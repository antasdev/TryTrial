import type { UserEntity } from "../../domain/entities/user.entity";
import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { GetCurrentUserCommand } from "../dto/get-current-user.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves the latest UserEntity and nested UserProfileEntity from PostgreSQL
 * for a request already authenticated by JwtAuthGuard / JwtStrategy.
 */
export class GetCurrentUserUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: GetCurrentUserCommand): Promise<UserEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    let user: UserEntity | null;
    try {
      user = await this.userRepository.findById(userId);
    } catch (error) {
      this.logger.error(
        "Failed to retrieve current authenticated user from PostgreSQL",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    return user;
  }
}
