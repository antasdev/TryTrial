import {
  AccessTokenUnauthorizedException,
  BlockRelationshipNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { UnblockUserUseCase } from "./unblock-user.use-case";

describe("UnblockUserUseCase", () => {
  let userBlockRepository: jest.Mocked<IUserBlockRepository>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: UnblockUserUseCase;

  const blockerUserId = "550e8400-e29b-41d4-a716-446655440000";
  const blockedUserId = "550e8400-e29b-41d4-a716-446655440001";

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
    useCase = new UnblockUserUseCase(userBlockRepository, logger);
  });

  it("removes the directional block owned by the authenticated user", async () => {
    userBlockRepository.deleteBlock.mockResolvedValue({
      unblockedUserId: blockedUserId,
      unblocked: true,
    });

    const result = await useCase.execute({
      blockerUserId,
      blockedUserId,
    });

    expect(userBlockRepository.deleteBlock).toHaveBeenCalledWith({
      blockerUserId,
      blockedUserId,
    });
    expect(result).toEqual({
      unblockedUserId: blockedUserId,
      unblocked: true,
    });
  });

  it("rejects self-unblock as BlockRelationshipNotFoundException without hitting repository", async () => {
    await expect(
      useCase.execute({
        blockerUserId,
        blockedUserId: blockerUserId,
      }),
    ).rejects.toBeInstanceOf(BlockRelationshipNotFoundException);

    expect(userBlockRepository.deleteBlock).not.toHaveBeenCalled();
  });

  it("propagates BlockRelationshipNotFoundException when relationship does not exist", async () => {
    userBlockRepository.deleteBlock.mockRejectedValue(
      new BlockRelationshipNotFoundException(),
    );

    await expect(
      useCase.execute({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(BlockRelationshipNotFoundException);

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("rejects missing authenticated blockerUserId", async () => {
    await expect(
      useCase.execute({ blockerUserId: "", blockedUserId }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });

  it("logs unexpected repository errors", async () => {
    userBlockRepository.deleteBlock.mockRejectedValue(new Error("db error"));

    await expect(
      useCase.execute({ blockerUserId, blockedUserId }),
    ).rejects.toThrow("db error");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to delete user block in PostgreSQL",
      {
        blockerUserId,
        blockedUserId,
        errorName: "Error",
      },
    );
  });
});
