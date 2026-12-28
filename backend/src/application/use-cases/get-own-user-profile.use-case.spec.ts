import type { UserProfileEntity } from "../../domain/entities/user.entity";
import {
  AccessTokenUnauthorizedException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { GetOwnUserProfileUseCase } from "./get-own-user-profile.use-case";

describe("GetOwnUserProfileUseCase", () => {
  let userRepository: jest.Mocked<
    Pick<IUserRepository, "findOwnProfileByUserId">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: GetOwnUserProfileUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const createdAt = new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = new Date("2026-12-14T09:30:00.000Z");

  const profileEntity: UserProfileEntity = {
    id: "profile-uuid-1",
    userId,
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
    phoneNo: "+919876543210",
    dateOfBirth: new Date("2001-05-14T00:00:00.000Z"),
    profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
    bio: "Midfielder based in Kochi",
    location: "Kochi, Kerala",
    showOnlineStatus: true,
    lastSeenAt: new Date("2026-12-14T09:20:00.000Z"),
    createdAt,
    updatedAt,
  };

  beforeEach(() => {
    userRepository = {
      findOwnProfileByUserId: jest.fn().mockResolvedValue(profileEntity),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new GetOwnUserProfileUseCase(
      userRepository as unknown as IUserRepository,
      logger,
    );
  });

  it("retrieves the authenticated user's profile from the repository", async () => {
    const result = await useCase.execute({ userId: `  ${userId}  ` });

    expect(userRepository.findOwnProfileByUserId).toHaveBeenCalledWith(userId);
    expect(result).toEqual(profileEntity);
  });

  it("throws UserProfileNotFoundException when profile does not exist", async () => {
    userRepository.findOwnProfileByUserId.mockResolvedValueOnce(null);

    await expect(useCase.execute({ userId })).rejects.toBeInstanceOf(
      UserProfileNotFoundException,
    );
  });

  it("throws AccessTokenUnauthorizedException when userId is blank", async () => {
    await expect(useCase.execute({ userId: "   " })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
    expect(userRepository.findOwnProfileByUserId).not.toHaveBeenCalled();
  });

  it("logs error name safely and propagates unexpected repository failures", async () => {
    userRepository.findOwnProfileByUserId.mockRejectedValueOnce(
      new Error("PostgreSQL connection refused"),
    );

    await expect(useCase.execute({ userId })).rejects.toThrow(
      "PostgreSQL connection refused",
    );

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to retrieve authenticated user's profile from PostgreSQL",
      {
        userId,
        errorName: "Error",
      },
    );
  });
});
