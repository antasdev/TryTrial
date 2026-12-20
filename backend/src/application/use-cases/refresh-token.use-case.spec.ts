import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  AccountInactiveException,
  AccountSuspendedException,
  RefreshTokenInvalidException,
  RefreshTokenReuseDetectedException,
} from "../../domain/exceptions/domain.exception";
import type {
  IUserRepository,
  SessionUserRecord,
} from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { RefreshTokenUseCase } from "./refresh-token.use-case";

describe("RefreshTokenUseCase", () => {
  let userRepository: jest.Mocked<Pick<IUserRepository, "findForSessionById">>;
  let tokenService: jest.Mocked<ITokenService>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: RefreshTokenUseCase;

  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const familyId = "660e8400-e29b-41d4-a716-446655440000";
  const tokenId = "770e8400-e29b-41d4-a716-446655440000";

  const activeSessionUser: SessionUserRecord = {
    userId,
    email: "rahul@example.com",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
  };

  beforeEach(() => {
    userRepository = {
      findForSessionById: jest.fn().mockResolvedValue(activeSessionUser),
    };
    tokenService = {
      issueAuthTokens: jest.fn(),
      verifyRefreshToken: jest.fn().mockResolvedValue({
        status: "VALID",
        claims: {
          userId,
          familyId,
          tokenId,
          refreshTokenHash: "current-refresh-hash",
        },
      }),
      rotateAuthTokens: jest.fn().mockResolvedValue({
        accessToken: "rotated-access-jwt",
        accessExpiresInSeconds: 900,
        refreshToken: "rotated-refresh-jwt",
        refreshTokenHash: "rotated-refresh-hash",
        refreshExpiresInSeconds: 604800,
        familyId,
        csrfToken: "rotated-csrf-token",
      }),
      verifyAccessToken: jest.fn(),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    authSessionStore = {
      storeRefreshSession: jest.fn(),
      rotateRefreshSession: jest.fn().mockResolvedValue("ROTATED"),
      revokeRefreshSessionFamily: jest.fn().mockResolvedValue(undefined),
      revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
      isUserRevoked: jest.fn().mockResolvedValue(false),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new RefreshTokenUseCase(
      userRepository as unknown as IUserRepository,
      tokenService,
      authSessionStore,
      logger,
    );
  });

  it("verifies token, validates ACTIVE PostgreSQL user, atomically rotates Redis session, and returns new tokens", async () => {
    const result = await useCase.execute({
      refreshToken: "valid-refresh-jwt",
    });

    expect(tokenService.verifyRefreshToken).toHaveBeenCalledWith(
      "valid-refresh-jwt",
    );
    expect(userRepository.findForSessionById).toHaveBeenCalledWith(userId);
    expect(tokenService.rotateAuthTokens).toHaveBeenCalledWith({
      userId,
      role: UserRole.USER,
      familyId,
    });
    expect(authSessionStore.rotateRefreshSession).toHaveBeenCalledWith({
      userId,
      familyId,
      currentRefreshTokenHash: "current-refresh-hash",
      newRefreshTokenHash: "rotated-refresh-hash",
      ttlSeconds: 604800,
    });
    expect(result).toEqual({
      accessToken: "rotated-access-jwt",
      accessExpiresInSeconds: 900,
      refreshToken: "rotated-refresh-jwt",
      refreshExpiresInSeconds: 604800,
      csrfToken: "rotated-csrf-token",
    });
  });

  it("throws RefreshTokenInvalidException when refresh token cookie is missing or empty", async () => {
    await expect(useCase.execute({ refreshToken: undefined })).rejects.toThrow(
      RefreshTokenInvalidException,
    );
    await expect(useCase.execute({ refreshToken: "   " })).rejects.toThrow(
      RefreshTokenInvalidException,
    );

    expect(tokenService.verifyRefreshToken).not.toHaveBeenCalled();
    expect(userRepository.findForSessionById).not.toHaveBeenCalled();
  });

  it("throws RefreshTokenInvalidException when JWT signature, expiry, type, or claims are invalid", async () => {
    tokenService.verifyRefreshToken.mockResolvedValueOnce({
      status: "INVALID",
    });

    await expect(
      useCase.execute({ refreshToken: "bad-or-expired-or-access-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenInvalidException);

    expect(userRepository.findForSessionById).not.toHaveBeenCalled();
    expect(authSessionStore.rotateRefreshSession).not.toHaveBeenCalled();
  });

  it("revokes session family and throws RefreshTokenInvalidException when PostgreSQL user is missing or unverified", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenInvalidException);
    expect(authSessionStore.revokeRefreshSessionFamily).toHaveBeenCalledWith(
      userId,
      familyId,
    );
    expect(authSessionStore.rotateRefreshSession).not.toHaveBeenCalled();

    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeSessionUser,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenInvalidException);
    expect(authSessionStore.revokeRefreshSessionFamily).toHaveBeenCalledTimes(
      2,
    );
  });

  it("revokes all user sessions and throws AccountSuspendedException when PostgreSQL user is BLOCKED", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeSessionUser,
      status: AccountStatus.BLOCKED,
    });

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(AccountSuspendedException);

    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId,
      currentFamilyId: familyId,
      accessRevocationTtlSeconds: 900,
    });
    expect(authSessionStore.rotateRefreshSession).not.toHaveBeenCalled();
  });

  it("revokes all user sessions and throws AccountInactiveException when PostgreSQL user is INACTIVE", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeSessionUser,
      status: AccountStatus.INACTIVE,
    });

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(AccountInactiveException);

    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId,
      currentFamilyId: familyId,
      accessRevocationTtlSeconds: 900,
    });
    expect(authSessionStore.rotateRefreshSession).not.toHaveBeenCalled();
  });

  it("uses authoritative PostgreSQL role instead of old JWT claims when issuing rotated access tokens", async () => {
    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeSessionUser,
      role: UserRole.ADMIN,
    });

    await useCase.execute({ refreshToken: "valid-refresh-jwt" });

    expect(tokenService.rotateAuthTokens).toHaveBeenCalledWith({
      userId,
      role: UserRole.ADMIN,
      familyId,
    });
  });

  it("throws RefreshTokenInvalidException when Redis session is MISSING or EXPIRED", async () => {
    authSessionStore.rotateRefreshSession
      .mockResolvedValueOnce("MISSING")
      .mockResolvedValueOnce("EXPIRED");

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenInvalidException);

    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenInvalidException);
  });

  it("logs safely and throws RefreshTokenReuseDetectedException when Redis detects reuse", async () => {
    authSessionStore.rotateRefreshSession.mockResolvedValueOnce(
      "REUSE_DETECTED",
    );

    await expect(
      useCase.execute({ refreshToken: "reused-refresh-jwt" }),
    ).rejects.toBeInstanceOf(RefreshTokenReuseDetectedException);

    expect(logger.warn).toHaveBeenCalledWith(
      "Refresh token reuse detected; session family revoked",
      {
        userId,
        familyId,
      },
    );
    const serializedLog = JSON.stringify(logger.warn.mock.calls);
    expect(serializedLog).not.toContain("reused-refresh-jwt");
    expect(serializedLog).not.toContain("current-refresh-hash");
  });

  it("allows only one concurrent refresh request to rotate and rejects the second with reuse detection", async () => {
    let activeHash = "current-refresh-hash";
    let familyStatus: "ACTIVE" | "REVOKED" = "ACTIVE";

    authSessionStore.rotateRefreshSession.mockImplementation((input) => {
      if (familyStatus !== "ACTIVE") {
        return Promise.resolve("REUSE_DETECTED");
      }
      if (input.currentRefreshTokenHash !== activeHash) {
        familyStatus = "REVOKED";
        activeHash = "";
        return Promise.resolve("REUSE_DETECTED");
      }
      activeHash = input.newRefreshTokenHash;
      return Promise.resolve("ROTATED");
    });

    tokenService.rotateAuthTokens
      .mockResolvedValueOnce({
        accessToken: "access-1",
        accessExpiresInSeconds: 900,
        refreshToken: "refresh-1",
        refreshTokenHash: "hash-1",
        refreshExpiresInSeconds: 604800,
        familyId,
        csrfToken: "csrf-1",
      })
      .mockResolvedValueOnce({
        accessToken: "access-2",
        accessExpiresInSeconds: 900,
        refreshToken: "refresh-2",
        refreshTokenHash: "hash-2",
        refreshExpiresInSeconds: 604800,
        familyId,
        csrfToken: "csrf-2",
      });

    const settled = await Promise.allSettled([
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ]);

    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(
      RefreshTokenReuseDetectedException,
    );
    expect(familyStatus).toBe("REVOKED");
  });

  it("propagates Redis, database, and token generation errors safely without leaking secrets", async () => {
    userRepository.findForSessionById.mockRejectedValueOnce(
      new Error("PostgreSQL connection error"),
    );
    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toThrow("PostgreSQL connection error");

    tokenService.rotateAuthTokens.mockRejectedValueOnce(
      new Error("JWT signing error"),
    );
    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toThrow("JWT signing error");

    authSessionStore.rotateRefreshSession.mockRejectedValueOnce(
      new Error("Redis connection refused"),
    );
    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toThrow("Redis connection refused");

    userRepository.findForSessionById.mockResolvedValueOnce({
      ...activeSessionUser,
      status: AccountStatus.BLOCKED,
    });
    authSessionStore.revokeAllUserSessions.mockRejectedValueOnce(
      new Error("Redis timeout during revocation"),
    );
    await expect(
      useCase.execute({ refreshToken: "valid-refresh-jwt" }),
    ).rejects.toThrow("Redis timeout during revocation");

    const serializedErrorLogs = JSON.stringify(logger.error.mock.calls);
    expect(serializedErrorLogs).not.toContain("valid-refresh-jwt");
    expect(serializedErrorLogs).not.toContain("rotated-refresh-jwt");
    expect(serializedErrorLogs).not.toContain("current-refresh-hash");
    expect(serializedErrorLogs).not.toContain("rotated-refresh-hash");
  });
});
