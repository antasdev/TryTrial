import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { ListBlockedUsersUseCase } from "./list-blocked-users.use-case";

describe("ListBlockedUsersUseCase", () => {
  let userBlockRepository: jest.Mocked<IUserBlockRepository>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: ListBlockedUsersUseCase;

  const blockerUserId = "550e8400-e29b-41d4-a716-446655440000";

  beforeEach(() => {
    userBlockRepository = {
      createBlock: jest.fn(),
      deleteBlock: jest.fn(),
      listBlockedUsers: jest.fn(),
      isBlockedBy: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    useCase = new ListBlockedUsersUseCase(userBlockRepository, logger);
  });

  it("lists only blocked users for blockerUserId and computes pagination metadata", async () => {
    userBlockRepository.listBlockedUsers.mockResolvedValue({
      items: [
        {
          blockId: "block-1",
          blockedUserId: "user-b",
          userName: "arjun_st",
          displayName: "Arjun ST",
          profileImage: "public/users/user-b/avatar.webp",
          blockedAt: new Date("2026-12-29T08:00:00.000Z"),
        },
      ],
      totalItems: 25,
    });

    const result = await useCase.execute({
      blockerUserId,
      page: 2,
      limit: 10,
    });

    expect(userBlockRepository.listBlockedUsers).toHaveBeenCalledWith({
      blockerUserId,
      page: 2,
      limit: 10,
    });
    expect(result).toEqual({
      items: [
        {
          blockId: "block-1",
          blockedUserId: "user-b",
          userName: "arjun_st",
          displayName: "Arjun ST",
          profileImage: "public/users/user-b/avatar.webp",
          blockedAt: "2026-12-29T08:00:00.000Z",
        },
      ],
      pagination: {
        page: 2,
        limit: 10,
        totalItems: 25,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      },
    });
  });

  it("applies default page=1 and limit=20 and clamps limit to max 50", async () => {
    userBlockRepository.listBlockedUsers.mockResolvedValue({
      items: [],
      totalItems: 0,
    });

    const result = await useCase.execute({
      blockerUserId,
      page: 0,
      limit: 200,
    });

    expect(userBlockRepository.listBlockedUsers).toHaveBeenCalledWith({
      blockerUserId,
      page: 1,
      limit: 50,
    });
    expect(result.pagination).toEqual({
      page: 1,
      limit: 50,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("rejects missing authenticated blockerUserId", async () => {
    await expect(useCase.execute({ blockerUserId: " " })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
  });

  it("logs unexpected repository failures", async () => {
    userBlockRepository.listBlockedUsers.mockRejectedValue(
      new Error("query timeout"),
    );

    await expect(useCase.execute({ blockerUserId })).rejects.toThrow(
      "query timeout",
    );

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to list blocked users in PostgreSQL",
      {
        blockerUserId,
        page: 1,
        limit: 20,
        errorName: "Error",
      },
    );
  });
});
