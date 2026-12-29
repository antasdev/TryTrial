import {
  AccessTokenUnauthorizedException,
  ForbiddenActionException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type {
  IUserRepository,
  PublicUserProfileRecord,
} from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { GetPublicUserProfileUseCase } from "./get-public-user-profile.use-case";

describe("GetPublicUserProfileUseCase", () => {
  const requesterUserId = "550e8400-e29b-41d4-a716-446655440000";
  const targetUserId = "550e8400-e29b-41d4-a716-446655440001";

  const publicProfile: PublicUserProfileRecord = {
    id: "profile-uuid-1",
    userId: targetUserId,
    userName: "arjun_st",
    displayName: "Arjun ST",
    profileImage: "public/users/target/avatar.webp",
    bio: "Striker",
    location: "Kochi",
    showOnlineStatus: true,
    lastSeenAt: new Date("2026-12-29T08:00:00.000Z"),
  };

  let userRepository: jest.Mocked<
    Pick<IUserRepository, "findPublicProfileByUserId">
  >;
  let userBlockRepository: jest.Mocked<
    Pick<IUserBlockRepository, "isBlockedBy">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: GetPublicUserProfileUseCase;

  beforeEach(() => {
    userRepository = {
      findPublicProfileByUserId: jest.fn().mockResolvedValue(publicProfile),
    };
    userBlockRepository = {
      isBlockedBy: jest.fn().mockResolvedValue(false),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    useCase = new GetPublicUserProfileUseCase(
      userRepository as unknown as IUserRepository,
      userBlockRepository as unknown as IUserBlockRepository,
      logger,
    );
  });

  it("returns public profile for an eligible active user who has not blocked requester", async () => {
    const result = await useCase.execute({ requesterUserId, targetUserId });

    expect(userRepository.findPublicProfileByUserId).toHaveBeenCalledWith(
      targetUserId,
    );
    expect(userBlockRepository.isBlockedBy).toHaveBeenCalledWith({
      blockerUserId: targetUserId,
      blockedUserId: requesterUserId,
    });
    expect(result).toEqual(publicProfile);
  });

  it("skips block lookup when requester views their own public profile", async () => {
    const result = await useCase.execute({
      requesterUserId,
      targetUserId: requesterUserId,
    });

    expect(userBlockRepository.isBlockedBy).not.toHaveBeenCalled();
    expect(result).toEqual(publicProfile);
  });

  it("throws UserNotFoundException when target user is missing or ineligible without checking blocks", async () => {
    userRepository.findPublicProfileByUserId.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ requesterUserId, targetUserId }),
    ).rejects.toBeInstanceOf(UserNotFoundException);

    expect(userBlockRepository.isBlockedBy).not.toHaveBeenCalled();
  });

  it("throws ForbiddenActionException when target has directionally blocked requester", async () => {
    userBlockRepository.isBlockedBy.mockResolvedValueOnce(true);

    await expect(
      useCase.execute({ requesterUserId, targetUserId }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);
  });

  it("throws AccessTokenUnauthorizedException when requesterUserId is empty", async () => {
    await expect(
      useCase.execute({ requesterUserId: " ", targetUserId }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(userRepository.findPublicProfileByUserId).not.toHaveBeenCalled();
  });

  it("logs unexpected infrastructure errors on profile lookup or block check", async () => {
    userRepository.findPublicProfileByUserId.mockRejectedValueOnce(
      new Error("db down"),
    );

    await expect(
      useCase.execute({ requesterUserId, targetUserId }),
    ).rejects.toThrow("db down");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to retrieve public user profile from PostgreSQL",
      expect.objectContaining({
        requesterUserId,
        targetUserId,
        errorName: "Error",
      }),
    );

    userBlockRepository.isBlockedBy.mockRejectedValueOnce(
      new Error("block check timeout"),
    );
    await expect(
      useCase.execute({ requesterUserId, targetUserId }),
    ).rejects.toThrow("block check timeout");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to verify user-block authorization for public profile lookup",
      expect.objectContaining({
        requesterUserId,
        targetUserId,
        errorName: "Error",
      }),
    );
  });
});
