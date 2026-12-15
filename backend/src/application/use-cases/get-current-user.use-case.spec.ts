import type { UserEntity } from "../../domain/entities/user.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { GetCurrentUserUseCase } from "./get-current-user.use-case";

describe("GetCurrentUserUseCase", () => {
  let userRepository: jest.Mocked<Pick<IUserRepository, "findById">>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: GetCurrentUserUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const createdAt = new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = new Date("2026-12-14T09:30:00.000Z");

  const userEntity: UserEntity = {
    id: userId,
    email: "rahul@example.com",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: createdAt,
    blockedAt: null,
    erasureRequestedAt: null,
    erasureScheduledAt: null,
    erasureCancelledAt: null,
    erasureCompletedAt: null,
    createdAt,
    updatedAt,
    profile: {
      id: "profile-uuid-1",
      userId,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
      bio: null,
      location: "Kochi, Kerala",
      showOnlineStatus: true,
      lastSeenAt: null,
      createdAt,
      updatedAt,
    },
  };

  beforeEach(() => {
    userRepository = {
      findById: jest.fn().mockResolvedValue(userEntity),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new GetCurrentUserUseCase(
      userRepository as unknown as IUserRepository,
      logger,
    );
  });

  it("retrieves the latest UserEntity and profile from repository", async () => {
    const result = await useCase.execute({ userId });

    expect(userRepository.findById).toHaveBeenCalledWith(userId);
    expect(result).toEqual(userEntity);
  });

  it("handles users without optional profile safely", async () => {
    userRepository.findById.mockResolvedValueOnce({
      ...userEntity,
      profile: null,
    });

    const result = await useCase.execute({ userId });

    expect(result.profile).toBeNull();
  });

  it("throws AccessTokenUnauthorizedException when userId is blank or user does not exist", async () => {
    await expect(useCase.execute({ userId: "   " })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
    expect(userRepository.findById).not.toHaveBeenCalled();

    userRepository.findById.mockResolvedValueOnce(null);
    await expect(useCase.execute({ userId })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
  });

  it("logs safely and propagates repository errors", async () => {
    userRepository.findById.mockRejectedValueOnce(
      new Error("PostgreSQL connection timeout"),
    );

    await expect(useCase.execute({ userId })).rejects.toThrow(
      "PostgreSQL connection timeout",
    );
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to retrieve current authenticated user from PostgreSQL",
      {
        userId,
        errorName: "Error",
      },
    );
  });
});
