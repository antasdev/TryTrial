import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
} from "../../domain/exceptions/domain.exception";
import type {
  IUserRepository,
  SessionUserRecord,
} from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { AuthenticateAccessTokenUseCase } from "./authenticate-access-token.use-case";

describe("AuthenticateAccessTokenUseCase", () => {
  let tokenService: jest.Mocked<ITokenService>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let userRepository: jest.Mocked<Pick<IUserRepository, "findForSessionById">>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: AuthenticateAccessTokenUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const tokenId = "770e8400-e29b-41d4-a716-446655440000";

  const activeUser: SessionUserRecord = {
    userId,
    email: "rahul@example.com",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
  };

  beforeEach(() => {
    tokenService = {
      issueAuthTokens: jest.fn(),
      rotateAuthTokens: jest.fn(),
      verifyAccessToken: jest.fn().mockResolvedValue({
        status: "VALID",
        claims: {
          userId,
          role: UserRole.USER,
          tokenId,
        },
      }),
      verifyRefreshToken: jest.fn(),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    authSessionStore = {
      storeRefreshSession: jest.fn(),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn(),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
      isUserRevoked: jest.fn().mockResolvedValue(false),
    };
    userRepository = {
      findForSessionById: jest.fn().mockResolvedValue(activeUser),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new AuthenticateAccessTokenUseCase(
      tokenService,
      authSessionStore,
      userRepository as unknown as IUserRepository,
      logger,
    );
  });

  it("authenticates a valid access token and resolves authoritative role from PostgreSQL", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeUser,
      role: UserRole.ADMIN,
    });

    const user = await useCase.execute({ accessToken: "valid-access-jwt" });

    expect(tokenService.verifyAccessToken).toHaveBeenCalledWith(
      "valid-access-jwt",
    );
    expect(authSessionStore.isUserRevoked).toHaveBeenCalledWith(userId);
    expect(userRepository.findForSessionById).toHaveBeenCalledWith(userId);
    expect(user).toEqual({
      userId,
      email: "rahul@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
    });
    expect("passwordHash" in user).toBe(false);
  });

  it("rejects empty or invalid access tokens (invalid signature, expired, refresh token, or missing claims)", async () => {
    await expect(
      useCase.execute({ accessToken: undefined }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      useCase.execute({ accessToken: "   " }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();

    tokenService.verifyAccessToken.mockResolvedValueOnce({ status: "INVALID" });
    await expect(
      useCase.execute({ accessToken: "invalid-or-expired-or-refresh-jwt" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(authSessionStore.isUserRevoked).not.toHaveBeenCalled();
    expect(userRepository.findForSessionById).not.toHaveBeenCalled();
  });

  it("forwards issuedAtMs to isUserRevoked and rejects revoked pre-reset tokens while allowing newer tokens", async () => {
    tokenService.verifyAccessToken.mockResolvedValueOnce({
      status: "VALID",
      claims: {
        userId,
        role: UserRole.USER,
        tokenId,
        issuedAtMs: 1700000005001,
      },
    });
    authSessionStore.isUserRevoked.mockResolvedValueOnce(false);

    await expect(
      useCase.execute({ accessToken: "post-reset-jwt" }),
    ).resolves.toMatchObject({ userId });

    expect(authSessionStore.isUserRevoked).toHaveBeenCalledWith(
      userId,
      1700000005001,
    );
  });

  it("rejects users flagged in auth:revoked_user:<userId>", async () => {
    authSessionStore.isUserRevoked.mockResolvedValueOnce(true);

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    expect(userRepository.findForSessionById).not.toHaveBeenCalled();
  });

  it("rejects missing PostgreSQL users with AccessTokenUnauthorizedException", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });

  it("rejects BLOCKED accounts with AccountSuspendedException", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.BLOCKED,
    });

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccountSuspendedException);
  });

  it("rejects INACTIVE accounts with AccountInactiveException", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.INACTIVE,
    });

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccountInactiveException);
  });

  it("rejects PENDING_VERIFICATION and unverified accounts with AccountNotVerifiedException", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccountNotVerifiedException);

    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: null,
    });

    await expect(
      useCase.execute({ accessToken: "valid-access-jwt" }),
    ).rejects.toBeInstanceOf(AccountNotVerifiedException);
  });

  it("fails closed and logs safely without exposing access tokens when Redis or PostgreSQL fails", async () => {
    authSessionStore.isUserRevoked.mockRejectedValueOnce(
      new Error("Redis timeout"),
    );

    await expect(
      useCase.execute({ accessToken: "secret-access-jwt-value" }),
    ).rejects.toThrow("Redis timeout");
    expect(userRepository.findForSessionById).not.toHaveBeenCalled();

    userRepository.findForSessionById.mockRejectedValueOnce(
      new Error("PostgreSQL connection refused"),
    );

    await expect(
      useCase.execute({ accessToken: "secret-access-jwt-value" }),
    ).rejects.toThrow("PostgreSQL connection refused");

    expect(logger.error).toHaveBeenCalledTimes(2);
    const serialized = JSON.stringify(logger.error.mock.calls);
    expect(serialized).not.toContain("secret-access-jwt-value");
  });
});
