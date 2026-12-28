import type { UserProfileEntity } from "../../domain/entities/user.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type {
  IUserRepository,
  UpdateOwnProfileInput,
} from "../../domain/repositories/user.repository.interface";
import type { UpdateOwnUserProfileCommand } from "../dto/update-own-user-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

function toUtcDateOnly(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(
      Date.UTC(
        value.getUTCFullYear(),
        value.getUTCMonth(),
        value.getUTCDate(),
      ),
    );
  }

  const [yearStr, monthStr, dayStr] = value.split("-");
  return new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)),
  );
}

/**
 * Updates allowed fields on the authenticated user's own UserProfileEntity
 * while preserving omitted fields and propagating domain conflict/missing errors.
 */
export class UpdateOwnUserProfileUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: UpdateOwnUserProfileCommand,
  ): Promise<UserProfileEntity> {
    const userId =
      typeof command.userId === "string" ? command.userId.trim() : "";
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const input: UpdateOwnProfileInput = {};
    if (command.userName !== undefined) {
      input.userName = command.userName.trim().toLowerCase();
    }
    if (command.displayName !== undefined) {
      input.displayName = command.displayName.trim();
    }
    if (command.phoneNo !== undefined) {
      input.phoneNo =
        command.phoneNo === null ? null : command.phoneNo.trim();
    }
    if (command.dateOfBirth !== undefined) {
      input.dateOfBirth =
        command.dateOfBirth === null ? null : toUtcDateOnly(command.dateOfBirth);
    }
    if (command.bio !== undefined) {
      input.bio = command.bio === null ? null : command.bio.trim();
    }
    if (command.location !== undefined) {
      input.location =
        command.location === null ? null : command.location.trim();
    }
    if (command.showOnlineStatus !== undefined) {
      input.showOnlineStatus = command.showOnlineStatus;
    }

    let updated: UserProfileEntity | null;
    try {
      updated = await this.userRepository.updateOwnProfileByUserId(
        userId,
        input,
      );
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error(
          "Failed to update authenticated user's profile in PostgreSQL",
          {
            userId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
      throw error;
    }

    if (!updated) {
      throw new UserProfileNotFoundException();
    }

    return updated;
  }
}
