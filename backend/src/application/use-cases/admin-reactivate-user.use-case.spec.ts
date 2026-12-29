import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccessTokenUnauthorizedException,
  ForbiddenActionException,
  InvalidAccountStateException,
  ResourceNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IAdminUserRepository } from "../../domain/repositories/admin-user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { AdminReactivateUserUseCase } from "./admin-reactivate-user.use-case";

describe("AdminReactivateUserUseCase", () => {
  const adminUserId = "550e8400-e29b-41d4-a716-446655440000";
  const targetUserId = "550e8400-e29b-41d4-a716-446655440001";

  let adminUserRepository: jest.Mocked<
    Pick<IAdminUserRepository, "reactivateUser">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: AdminReactivateUserUseCase;

  beforeEach(() => {
    adminUserRepository = {
      reactivateUser: jest.fn().mockResolvedValue({
        userId: targetUserId,
        status: AccountStatus.ACTIVE,
      }),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new AdminReactivateUserUseCase(
      adminUserRepository as unknown as IAdminUserRepository,
      logger,
    );
  });

  it("reactivates eligible USER account without interacting with Redis revocation watermark", async () => {
    const result = await useCase.execute({
      targetUserId,
      adminUserId,
    });

    expect(adminUserRepository.reactivateUser).toHaveBeenCalledWith({
      targetUserId,
    });
    expect(logger.info).toHaveBeenCalledWith(
      "Administrator reactivated user account",
      {
        targetUserId,
        adminUserId,
      },
    );
    expect(result).toEqual({
      userId: targetUserId,
      status: AccountStatus.ACTIVE,
    });
  });

  it("rejects empty identifiers cleanly", async () => {
    await expect(
      useCase.execute({ targetUserId: "", adminUserId }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    expect(adminUserRepository.reactivateUser).not.toHaveBeenCalled();
  });

  it("propagates 404, 403 ADMIN-target, and 422 eligibility errors cleanly", async () => {
    for (const err of [
      new ResourceNotFoundException(),
      new ForbiddenActionException("Only USER accounts can be reactivated."),
      new InvalidAccountStateException(
        "Cannot reactivate an account pending email verification.",
      ),
      new InvalidAccountStateException(
        "Cannot reactivate an account with a pending erasure request.",
      ),
      new InvalidAccountStateException(
        "Cannot reactivate an account whose erasure has already completed.",
      ),
      new InvalidAccountStateException("User account is already active."),
    ]) {
      adminUserRepository.reactivateUser.mockRejectedValueOnce(err);
      await expect(
        useCase.execute({ targetUserId, adminUserId }),
      ).rejects.toBe(err);
      expect(logger.error).not.toHaveBeenCalled();
    }
  });

  it("logs sanitized metadata and rethrows unexpected DB errors", async () => {
    const dbError = new Error("DB failure");
    adminUserRepository.reactivateUser.mockRejectedValueOnce(dbError);

    await expect(
      useCase.execute({ targetUserId, adminUserId }),
    ).rejects.toBe(dbError);

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to reactivate user account in PostgreSQL",
      {
        targetUserId,
        adminUserId,
        errorName: "Error",
      },
    );
  });
});
