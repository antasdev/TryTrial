import type { UserProfileEntity } from "../../domain/entities/user.entity";
import {
  AccessTokenUnauthorizedException,
  UsernameTakenException,
  UserProfileNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { UpdateOwnUserProfileUseCase } from "./update-own-user-profile.use-case";

describe("UpdateOwnUserProfileUseCase", () => {
  let userRepository: jest.Mocked<
    Pick<IUserRepository, "updateOwnProfileByUserId">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: UpdateOwnUserProfileUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const updatedProfile: UserProfileEntity = {
    id: "profile-uuid-1",
    userId,
    userName: "rahul_updated",
    displayName: "Rahul Updated",
    phoneNo: "+919876543210",
    dateOfBirth: new Date("2001-05-14T00:00:00.000Z"),
    profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
    bio: "Midfielder",
    location: "Kochi, Kerala",
    showOnlineStatus: false,
    lastSeenAt: new Date("2026-12-14T09:20:00.000Z"),
    createdAt: new Date("2026-12-10T08:00:00.000Z"),
    updatedAt: new Date("2026-12-22T09:00:00.000Z"),
  };

  beforeEach(() => {
    userRepository = {
      updateOwnProfileByUserId: jest.fn().mockResolvedValue(updatedProfile),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new UpdateOwnUserProfileUseCase(
      userRepository as unknown as IUserRepository,
      logger,
    );
  });

  it("updates profile with normalized inputs and UTC dateOfBirth conversion", async () => {
    const result = await useCase.execute({
      userId: `  ${userId}  `,
      userName: "  Rahul_Updated ",
      displayName: "  Rahul Updated ",
      phoneNo: " +919876543210 ",
      dateOfBirth: "2001-05-14",
      bio: " Midfielder ",
      location: " Kochi, Kerala ",
      showOnlineStatus: false,
    });

    expect(userRepository.updateOwnProfileByUserId).toHaveBeenCalledWith(
      userId,
      {
        userName: "rahul_updated",
        displayName: "Rahul Updated",
        phoneNo: "+919876543210",
        dateOfBirth: new Date("2001-05-14T00:00:00.000Z"),
        bio: "Midfielder",
        location: "Kochi, Kerala",
        showOnlineStatus: false,
      },
    );
    expect(result).toEqual(updatedProfile);
  });

  it("supports partial updates and explicit nulls while omitting undefined properties", async () => {
    await useCase.execute({
      userId,
      bio: null,
      showOnlineStatus: true,
    });

    const passedInput = userRepository.updateOwnProfileByUserId.mock.calls[0]?.[1];
    expect(passedInput).toEqual({
      bio: null,
      showOnlineStatus: true,
    });
    expect("userName" in (passedInput ?? {})).toBe(false);
    expect("dateOfBirth" in (passedInput ?? {})).toBe(false);
  });

  it("throws UserProfileNotFoundException when profile does not exist", async () => {
    userRepository.updateOwnProfileByUserId.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ userId, bio: "Updated bio" }),
    ).rejects.toBeInstanceOf(UserProfileNotFoundException);
  });

  it("propagates UsernameTakenException without logging an infrastructure error", async () => {
    userRepository.updateOwnProfileByUserId.mockRejectedValueOnce(
      new UsernameTakenException(),
    );

    await expect(
      useCase.execute({ userId, userName: "taken_handle" }),
    ).rejects.toBeInstanceOf(UsernameTakenException);

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("throws AccessTokenUnauthorizedException when userId is blank", async () => {
    await expect(
      useCase.execute({ userId: "   ", displayName: "Rahul" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(userRepository.updateOwnProfileByUserId).not.toHaveBeenCalled();
  });

  it("logs error name safely and propagates unexpected repository failures", async () => {
    userRepository.updateOwnProfileByUserId.mockRejectedValueOnce(
      new Error("PostgreSQL connection lost"),
    );

    await expect(
      useCase.execute({ userId, location: "Kochi" }),
    ).rejects.toThrow("PostgreSQL connection lost");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to update authenticated user's profile in PostgreSQL",
      {
        userId,
        errorName: "Error",
      },
    );
  });
});
