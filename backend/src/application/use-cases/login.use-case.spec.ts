import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
  InvalidCredentialsException,
} from "../../domain/exceptions/domain.exception";
import type {
  IUserRepository,
  LoginUserRecord,
} from "../../domain/repositories/user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { LoginUseCase } from "./login.use-case";

describe("LoginUseCase", () => {
  let userRepository: jest.Mocked<Pick<IUserRepository, "findForLoginByEmail">>;
  let passwordHasher: jest.Mocked<Pick<IPasswordHasher, "verify">>;
  let tokenService: jest.Mocked<ITokenService>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: LoginUseCase;

  const activeUser: LoginUserRecord = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "rahul@example.com",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: new Date("2026-12-14T10:00:00.000Z"),
    erasureRequestedAt: null,
    erasureScheduledAt: null,
    erasureCompletedAt: null,
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
  };

  beforeEach(() => {
    userRepository = {
      findForLoginByEmail: jest.fn().mockResolvedValue(activeUser),
    };
    passwordHasher = {
      verify: jest.fn().mockResolvedValue(true),
    };
    tokenService = {
      issueAuthTokens: jest.fn().mockResolvedValue({
        accessToken: "jwt-access-token",
        accessExpiresInSeconds: 900,
        refreshToken: "jwt-refresh-token",
        refreshTokenHash: "hmac-sha256-refresh-hash",
        refreshExpiresInSeconds: 604800,
        familyId: "family-uuid-123",
        csrfToken: "csrf-token-abc",
      }),
      rotateAuthTokens: jest.fn(),
      verifyAccessToken: jest.fn(),
      verifyRefreshToken: jest.fn(),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    authSessionStore = {
      storeRefreshSession: jest.fn().mockResolvedValue("STORED"),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn(),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
      isUserRevoked: jest.fn().mockResolvedValue(false),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new LoginUseCase(
      userRepository as unknown as IUserRepository,
      passwordHasher as unknown as IPasswordHasher,
      tokenService,
      authSessionStore,
      logger,
    );
  });

  it("normalizes email, verifies password, issues tokens, persists Redis refresh session, and returns login result", async () => {
    const result = await useCase.execute({
      email: "  Rahul@Example.COM ",
      password: "StrongPassword!123",
    });

    expect(userRepository.findForLoginByEmail).toHaveBeenCalledWith(
      "rahul@example.com",
    );
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      activeUser.passwordHash,
      "StrongPassword!123",
    );
    expect(tokenService.issueAuthTokens).toHaveBeenCalledWith({
      userId: activeUser.userId,
      role: UserRole.USER,
    });
    expect(authSessionStore.storeRefreshSession).toHaveBeenCalledWith({
      userId: activeUser.userId,
      familyId: "family-uuid-123",
      refreshTokenHash: "hmac-sha256-refresh-hash",
      ttlSeconds: 604800,
    });
    expect(result).toEqual({
      response: {
        accessToken: "jwt-access-token",
        expiresInSeconds: 900,
        user: {
          id: activeUser.userId,
          email: "rahul@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          hasPlayerProfile: false,
          activeClubMembership: null,
        },
      },
      refreshToken: "jwt-refresh-token",
      refreshExpiresInSeconds: 604800,
      csrfToken: "csrf-token-abc",
    });
  });

  it("runs dummy Argon2id verification and throws InvalidCredentialsException when email is not found", async () => {
    userRepository.findForLoginByEmail.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({
        email: "missing@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);

    expect(passwordHasher.verify).toHaveBeenCalledTimes(1);
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      expect.stringContaining("$argon2id$"),
      "StrongPassword!123",
    );
    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
    expect(authSessionStore.storeRefreshSession).not.toHaveBeenCalled();
  });

  it("runs dummy Argon2id verification and throws InvalidCredentialsException for passwordless accounts", async () => {
    userRepository.findForLoginByEmail.mockResolvedValueOnce({
      ...activeUser,
      passwordHash: null,
    });

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);

    expect(passwordHasher.verify).toHaveBeenCalledWith(
      expect.stringContaining("$argon2id$"),
      "StrongPassword!123",
    );
    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
  });

  it("throws InvalidCredentialsException when password verification returns false", async () => {
    passwordHasher.verify.mockResolvedValueOnce(false);

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "WrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);

    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
    expect(authSessionStore.storeRefreshSession).not.toHaveBeenCalled();
  });

  it("checks password before revealing PENDING_VERIFICATION status", async () => {
    userRepository.findForLoginByEmail.mockResolvedValue({
      ...activeUser,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });

    passwordHasher.verify.mockResolvedValueOnce(false);
    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "WrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);

    passwordHasher.verify.mockResolvedValueOnce(true);
    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(AccountNotVerifiedException);

    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
  });

  it("throws AccountNotVerifiedException when status is ACTIVE but emailVerifiedAt is null", async () => {
    userRepository.findForLoginByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: null,
    });

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(AccountNotVerifiedException);
  });

  it("throws AccountSuspendedException for BLOCKED accounts after valid password check", async () => {
    userRepository.findForLoginByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.BLOCKED,
    });

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(AccountSuspendedException);

    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
  });

  it("throws AccountInactiveException for INACTIVE accounts without active erasure window", async () => {
    userRepository.findForLoginByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.INACTIVE,
    });

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(AccountInactiveException);
  });

  it("throws AccountErasurePendingException for INACTIVE accounts inside an active erasure grace period", async () => {
    const requestedAt = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    const scheduledAt = new Date(Date.now() + 28 * 24 * 3600 * 1000);
    userRepository.findForLoginByEmail.mockResolvedValueOnce({
      ...activeUser,
      status: AccountStatus.INACTIVE,
      erasureRequestedAt: requestedAt,
      erasureScheduledAt: scheduledAt,
      erasureCompletedAt: null,
    });

    let thrown: unknown;
    try {
      await useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AccountErasurePendingException);
    expect((thrown as AccountErasurePendingException).details).toEqual({
      erasureRequestedAt: requestedAt.toISOString(),
      erasureScheduledAt: scheduledAt.toISOString(),
    });
  });

  it("logs safely without leaking secrets and rethrows when token generation fails", async () => {
    tokenService.issueAuthTokens.mockRejectedValueOnce(
      new Error("JWT signing failure"),
    );

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toThrow("JWT signing failure");

    expect(authSessionStore.storeRefreshSession).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to generate authentication tokens on login",
      {
        userId: activeUser.userId,
        errorName: "Error",
      },
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      "StrongPassword!123",
    );
  });

  it("logs safely without leaking secrets and rethrows when Redis refresh session persistence fails", async () => {
    authSessionStore.storeRefreshSession.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toThrow("Redis unavailable");

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to persist login refresh session in Redis",
      {
        userId: activeUser.userId,
        errorName: "Error",
      },
    );
    const serializedLog = JSON.stringify(logger.error.mock.calls);
    expect(serializedLog).not.toContain("jwt-refresh-token");
    expect(serializedLog).not.toContain("jwt-access-token");
    expect(serializedLog).not.toContain("hmac-sha256-refresh-hash");
    expect(serializedLog).not.toContain("StrongPassword!123");
  });

  it("propagates repository and password hasher errors without issuing tokens", async () => {
    userRepository.findForLoginByEmail.mockRejectedValueOnce(
      new Error("DB timeout"),
    );

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toThrow("DB timeout");

    passwordHasher.verify.mockRejectedValueOnce(new Error("Argon2 failure"));
    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toThrow("Argon2 failure");

    expect(tokenService.issueAuthTokens).not.toHaveBeenCalled();
  });

  it("mints tokens strictly after existing revocation cutoff and aborts concurrent logins when session store detects revocation", async () => {
    authSessionStore.getUserRevocationTimestamp = jest
      .fn()
      .mockResolvedValueOnce(1700000005000);

    await useCase.execute({
      email: "rahul@example.com",
      password: "StrongPassword!123",
    });

    expect(tokenService.issueAuthTokens).toHaveBeenCalledWith({
      userId: activeUser.userId,
      role: UserRole.USER,
      minIssuedAtMs: 1700000005001,
    });
    expect(authSessionStore.storeRefreshSession).toHaveBeenCalledWith({
      userId: activeUser.userId,
      familyId: "family-uuid-123",
      refreshTokenHash: "hmac-sha256-refresh-hash",
      ttlSeconds: 604800,
      expectedRevokedBeforeMs: 1700000005000,
    });

    authSessionStore.getUserRevocationTimestamp = jest
      .fn()
      .mockResolvedValueOnce(null);
    authSessionStore.storeRefreshSession.mockResolvedValueOnce("REVOKED");

    await expect(
      useCase.execute({
        email: "rahul@example.com",
        password: "StrongPassword!123",
      }),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });
});
