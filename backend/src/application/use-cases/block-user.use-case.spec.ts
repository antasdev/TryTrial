import {
  AccessTokenUnauthorizedException,
  CannotBlockSelfException,
  UserAlreadyBlockedException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IUserBlockRepository } from "../../domain/repositories/user-block.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { BlockUserUseCase } from "./block-user.use-case";

describe("BlockUserUseCase", () => {
  let userBlockRepository: jest.Mocked<IUserBlockRepository>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: BlockUserUseCase;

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
    useCase = new BlockUserUseCase(userBlockRepository, logger);
  });

  it("creates a directional user block and returns ISO timestamp", async () => {
    const blockedAt = new Date("2026-12-29T10:00:00.000Z");
    userBlockRepository.createBlock.mockResolvedValue({
      id: "block-uuid-1",
      blockerUserId,
      blockedUserId,
      blockedAt,
    });

    const result = await useCase.execute({
      blockerUserId,
      blockedUserId,
    });

    expect(userBlockRepository.createBlock).toHaveBeenCalledWith({
      blockerUserId,
      blockedUserId,
    });
    expect(result).toEqual({
      id: "block-uuid-1",
      blockedUserId,
      blockedAt: "2026-12-29T10:00:00.000Z",
    });
  });

  it("rejects self-blocking before calling repository", async () => {
    await expect(
      useCase.execute({
        blockerUserId,
        blockedUserId: blockerUserId,
      }),
    ).rejects.toBeInstanceOf(CannotBlockSelfException);

    expect(userBlockRepository.createBlock).not.toHaveBeenCalled();
  });

  it("rejects missing authenticated blockerUserId", async () => {
    await expect(
      useCase.execute({
        blockerUserId: " ",
        blockedUserId,
      }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(userBlockRepository.createBlock).not.toHaveBeenCalled();
  });

  it("propagates UserNotFoundException for nonexistent or ineligible targets without error logging", async () => {
    userBlockRepository.createBlock.mockRejectedValue(
      new UserNotFoundException(),
    );

    await expect(
      useCase.execute({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(UserNotFoundException);

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("propagates UserAlreadyBlockedException on duplicate block without error logging", async () => {
    userBlockRepository.createBlock.mockRejectedValue(
      new UserAlreadyBlockedException(),
    );

    await expect(
      useCase.execute({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(UserAlreadyBlockedException);

    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs unexpected infrastructure errors without logging sensitive user payloads", async () => {
    userBlockRepository.createBlock.mockRejectedValue(
      new Error("connection dropped"),
    );

    await expect(
      useCase.execute({ blockerUserId, blockedUserId }),
    ).rejects.toThrow("connection dropped");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to create user block in PostgreSQL",
      {
        blockerUserId,
        blockedUserId,
        errorName: "Error",
      },
    );
  });
});
