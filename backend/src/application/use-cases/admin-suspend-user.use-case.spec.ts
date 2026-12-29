import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccessTokenUnauthorizedException,
  AdminSessionRevocationUnavailableException,
  ForbiddenActionException,
  InvalidAccountStateException,
  ResourceNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IAdminUserRepository } from "../../domain/repositories/admin-user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { AdminSuspendUserUseCase } from "./admin-suspend-user.use-case";

describe("AdminSuspendUserUseCase", () => {
  const adminUserId = "550e8400-e29b-41d4-a716-446655440000";
  const targetUserId = "550e8400-e29b-41d4-a716-446655440001";
  const blockedAt = new Date("2026-12-29T12:00:00.000Z");

  let adminUserRepository: jest.Mocked<Pick<IAdminUserRepository, "suspendUser">>;
  let authSessionStore: jest.Mocked<
    Pick<IAuthSessionStore, "revokeAllUserSessions">
  >;
  let tokenService: jest.Mocked<Pick<ITokenService, "getAccessTokenTtlSeconds">>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: AdminSuspendUserUseCase;

  beforeEach(() => {
    adminUserRepository = {
      suspendUser: jest.fn().mockResolvedValue({
        userId: targetUserId,
        status: AccountStatus.BLOCKED,
        blockedAt,
        blockedBy: adminUserId,
      }),
    };
    authSessionStore = {
      revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
    };
    tokenService = {
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new AdminSuspendUserUseCase(
      adminUserRepository as unknown as IAdminUserRepository,
      authSessionStore as unknown as IAuthSessionStore,
      tokenService as unknown as ITokenService,
      logger,
    );
  });

  it("suspends eligible USER in PostgreSQL, revokes all Redis sessions & watermark, and logs audit reason", async () => {
    const result = await useCase.execute({
      targetUserId,
      adminUserId,
      reason: "  Policy violation  ",
    });

    const callArg = adminUserRepository.suspendUser.mock.calls[0]?.[0];
    expect(callArg?.targetUserId).toBe(targetUserId);
    expect(callArg?.adminUserId).toBe(adminUserId);
    expect(callArg?.blockedAt).toBeInstanceOf(Date);
    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId: targetUserId,
      accessRevocationTtlSeconds: 900,
    });
    expect(logger.info).toHaveBeenCalledWith(
      "Administrator suspended user account",
      {
        targetUserId,
        adminUserId,
        reason: "Policy violation",
      },
    );
    expect(result).toEqual({
      userId: targetUserId,
      status: AccountStatus.BLOCKED,
      blockedAt: blockedAt.toISOString(),
      blockedBy: adminUserId,
    });
  });

  it("rejects self-suspension before touching repository or Redis", async () => {
    await expect(
      useCase.execute({
        targetUserId: adminUserId,
        adminUserId,
      }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);

    expect(adminUserRepository.suspendUser).not.toHaveBeenCalled();
    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
  });

  it("rejects missing identifiers without hitting repository", async () => {
    await expect(
      useCase.execute({ targetUserId: " ", adminUserId }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    expect(adminUserRepository.suspendUser).not.toHaveBeenCalled();
  });

  it("propagates 404, 403 ADMIN-target, and 422 already-blocked without touching Redis", async () => {
    for (const err of [
      new ResourceNotFoundException(),
      new ForbiddenActionException("Only USER accounts can be suspended."),
      new InvalidAccountStateException("User account is already suspended."),
    ]) {
      adminUserRepository.suspendUser.mockRejectedValueOnce(err);
      await expect(
        useCase.execute({ targetUserId, adminUserId }),
      ).rejects.toBe(err);
      expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    }
  });

  it("logs safely and rethrows DB errors without calling Redis", async () => {
    const dbError = new Error("DB connection error");
    adminUserRepository.suspendUser.mockRejectedValueOnce(dbError);

    await expect(
      useCase.execute({ targetUserId, adminUserId }),
    ).rejects.toBe(dbError);

    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to suspend user account in PostgreSQL",
      {
        targetUserId,
        adminUserId,
        errorName: "Error",
      },
    );
  });

  it("fails explicitly with 503 SERVICE_UNAVAILABLE when post-commit Redis revocation fails", async () => {
    authSessionStore.revokeAllUserSessions.mockRejectedValueOnce(
      new Error("Redis ECONNREFUSED"),
    );

    await expect(
      useCase.execute({ targetUserId, adminUserId }),
    ).rejects.toBeInstanceOf(AdminSessionRevocationUnavailableException);

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to revoke target user sessions in Redis after PostgreSQL suspension commit",
      {
        targetUserId,
        adminUserId,
        errorName: "Error",
      },
    );
  });
});
