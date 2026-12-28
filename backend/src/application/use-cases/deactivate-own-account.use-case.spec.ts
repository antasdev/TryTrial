import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccessTokenUnauthorizedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
} from "../../domain/exceptions/domain.exception";
import type { IAccountLifecycleRepository } from "../../domain/repositories/account-lifecycle.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { DeactivateOwnAccountUseCase } from "./deactivate-own-account.use-case";

describe("DeactivateOwnAccountUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";

  let accountLifecycleRepository: jest.Mocked<IAccountLifecycleRepository>;
  let authSessionStore: jest.Mocked<
    Pick<IAuthSessionStore, "revokeAllUserSessions">
  >;
  let tokenService: jest.Mocked<Pick<ITokenService, "getAccessTokenTtlSeconds">>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: DeactivateOwnAccountUseCase;

  beforeEach(() => {
    accountLifecycleRepository = {
      deactivateOwnAccount: jest.fn().mockResolvedValue({
        userId,
        status: AccountStatus.INACTIVE,
      }),
      requestAccountErasure: jest.fn(),
      findErasureStatusByUserId: jest.fn(),
      cancelAccountErasure: jest.fn(),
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

    useCase = new DeactivateOwnAccountUseCase(
      accountLifecycleRepository,
      authSessionStore as unknown as IAuthSessionStore,
      tokenService as unknown as ITokenService,
      logger,
    );
  });

  it("deactivates an active user account and revokes all Redis sessions and active access tokens", async () => {
    const result = await useCase.execute({ userId: `  ${userId}  ` });

    expect(accountLifecycleRepository.deactivateOwnAccount).toHaveBeenCalledWith(
      userId,
    );
    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId,
      accessRevocationTtlSeconds: 900,
    });
    expect(result).toEqual({ status: AccountStatus.INACTIVE });
  });

  it("rejects empty or missing userId without touching repository or Redis", async () => {
    await expect(useCase.execute({ userId: "   " })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );

    expect(
      accountLifecycleRepository.deactivateOwnAccount,
    ).not.toHaveBeenCalled();
    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
  });

  it("propagates domain account-state restrictions without revoking sessions", async () => {
    const requestedAt = new Date("2026-12-20T00:00:00.000Z");
    const scheduledAt = new Date("2027-01-19T00:00:00.000Z");

    for (const domainError of [
      new AccountInactiveException(),
      new AccountSuspendedException(),
      new AccountNotVerifiedException(),
      new AccountErasurePendingException(requestedAt, scheduledAt),
      new AccessTokenUnauthorizedException(),
    ]) {
      accountLifecycleRepository.deactivateOwnAccount.mockRejectedValueOnce(
        domainError,
      );

      await expect(useCase.execute({ userId })).rejects.toBe(domainError);
      expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    }
  });

  it("logs sanitized metadata and skips Redis revocation when database deactivation fails", async () => {
    const dbError = new Error("Database connection lost");
    accountLifecycleRepository.deactivateOwnAccount.mockRejectedValueOnce(
      dbError,
    );

    await expect(useCase.execute({ userId })).rejects.toBe(dbError);

    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to deactivate user account in PostgreSQL",
      {
        userId,
        errorName: "Error",
      },
    );
  });

  it("logs sanitized metadata and propagates error if Redis revocation fails post-commit", async () => {
    const redisError = new Error("Redis unavailable");
    authSessionStore.revokeAllUserSessions.mockRejectedValueOnce(redisError);

    await expect(useCase.execute({ userId })).rejects.toBe(redisError);

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to revoke user sessions in Redis after account deactivation",
      {
        userId,
        errorName: "Error",
      },
    );
  });
});
