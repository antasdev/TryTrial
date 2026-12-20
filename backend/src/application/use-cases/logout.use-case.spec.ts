import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { LogoutUseCase } from "./logout.use-case";

describe("LogoutUseCase", () => {
  let tokenService: jest.Mocked<ITokenService>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: LogoutUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const familyId = "660e8400-e29b-41d4-a716-446655440000";
  const tokenId = "770e8400-e29b-41d4-a716-446655440000";

  beforeEach(() => {
    tokenService = {
      issueAuthTokens: jest.fn(),
      rotateAuthTokens: jest.fn(),
      verifyAccessToken: jest.fn(),
      verifyRefreshToken: jest.fn().mockResolvedValue({
        status: "VALID",
        claims: {
          userId,
          familyId,
          tokenId,
          refreshTokenHash: "hmac-refresh-hash",
        },
      }),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    authSessionStore = {
      storeRefreshSession: jest.fn(),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn().mockResolvedValue(undefined),
      revokeAllUserSessions: jest.fn(),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
      isUserRevoked: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new LogoutUseCase(tokenService, authSessionStore, logger);
  });

  it("verifies refresh JWT and revokes only that session family in Redis", async () => {
    const result = await useCase.execute({
      refreshToken: "valid-refresh-jwt",
    });

    expect(tokenService.verifyRefreshToken).toHaveBeenCalledWith(
      "valid-refresh-jwt",
    );
    expect(authSessionStore.revokeRefreshSessionFamily).toHaveBeenCalledTimes(
      1,
    );
    expect(authSessionStore.revokeRefreshSessionFamily).toHaveBeenCalledWith(
      userId,
      familyId,
    );
    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(result).toEqual({ loggedOut: true });
  });

  it("returns loggedOut=true safely when refresh cookie is missing or blank without calling Redis", async () => {
    await expect(useCase.execute({ refreshToken: undefined })).resolves.toEqual(
      {
        loggedOut: true,
      },
    );
    await expect(useCase.execute({ refreshToken: "   " })).resolves.toEqual({
      loggedOut: true,
    });

    expect(tokenService.verifyRefreshToken).not.toHaveBeenCalled();
    expect(authSessionStore.revokeRefreshSessionFamily).not.toHaveBeenCalled();
  });

  it("returns loggedOut=true safely when refresh JWT is invalid or expired without revoking Redis sessions", async () => {
    tokenService.verifyRefreshToken.mockResolvedValueOnce({
      status: "INVALID",
    });

    await expect(
      useCase.execute({ refreshToken: "expired-or-invalid-jwt" }),
    ).resolves.toEqual({ loggedOut: true });

    expect(tokenService.verifyRefreshToken).toHaveBeenCalledWith(
      "expired-or-invalid-jwt",
    );
    expect(authSessionStore.revokeRefreshSessionFamily).not.toHaveBeenCalled();
  });

  it("logs safely without leaking tokens and propagates Redis failures", async () => {
    authSessionStore.revokeRefreshSessionFamily.mockRejectedValueOnce(
      new Error("Redis connection timeout"),
    );

    await expect(
      useCase.execute({ refreshToken: "secret-refresh-jwt-value" }),
    ).rejects.toThrow("Redis connection timeout");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to revoke refresh session family on logout",
      {
        userId,
        errorName: "Error",
      },
    );
    const serializedLogs = JSON.stringify(logger.error.mock.calls);
    expect(serializedLogs).not.toContain("secret-refresh-jwt-value");
    expect(serializedLogs).not.toContain("hmac-refresh-hash");
  });
});
