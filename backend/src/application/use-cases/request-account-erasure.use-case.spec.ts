import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccessTokenUnauthorizedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
} from "../../domain/exceptions/domain.exception";
import type {
  IAccountLifecycleRepository,
  RequestAccountErasureInput,
} from "../../domain/repositories/account-lifecycle.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import {
  ERASURE_ACTION_TOKEN_TTL_SECONDS,
  type IErasureActionTokenStore,
} from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { RequestAccountErasureUseCase } from "./request-account-erasure.use-case";

describe("RequestAccountErasureUseCase", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const rawToken = "raw-opaque-erasure-action-token-12345";
  const tokenHash = "sha256-hashed-erasure-action-token-12345";

  let accountLifecycleRepository: jest.Mocked<IAccountLifecycleRepository>;
  let authSessionStore: jest.Mocked<
    Pick<IAuthSessionStore, "revokeAllUserSessions">
  >;
  let tokenService: jest.Mocked<Pick<ITokenService, "getAccessTokenTtlSeconds">>;
  let otpService: jest.Mocked<Pick<IOtpService, "generateOpaqueToken" | "hashToken">>;
  let erasureActionTokenStore: jest.Mocked<
    Pick<IErasureActionTokenStore, "createToken">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: RequestAccountErasureUseCase;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-12-07T18:00:00.000Z") });

    accountLifecycleRepository = {
      deactivateOwnAccount: jest.fn(),
      requestAccountErasure: jest.fn().mockImplementation(
        (input: RequestAccountErasureInput) =>
          Promise.resolve({
            userId: input.userId,
            status: AccountStatus.INACTIVE,
            erasureRequestedAt: input.requestedAt,
            erasureScheduledAt: input.scheduledAt,
          }),
      ),
      findErasureStatusByUserId: jest.fn(),
      cancelAccountErasure: jest.fn(),
    };
    authSessionStore = {
      revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
    };
    tokenService = {
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };
    otpService = {
      generateOpaqueToken: jest.fn().mockReturnValue(rawToken),
      hashToken: jest.fn().mockReturnValue(tokenHash),
    };
    erasureActionTokenStore = {
      createToken: jest.fn().mockResolvedValue(undefined),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new RequestAccountErasureUseCase(
      accountLifecycleRepository,
      authSessionStore as unknown as IAuthSessionStore,
      tokenService as unknown as ITokenService,
      otpService as unknown as IOtpService,
      erasureActionTokenStore as unknown as IErasureActionTokenStore,
      logger,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("sets 30-day erasure schedule in DB, revokes all sessions, stores hashed token, and returns raw token", async () => {
    const result = await useCase.execute({ userId: `  ${userId}  ` });

    expect(accountLifecycleRepository.requestAccountErasure).toHaveBeenCalledWith({
      userId,
      requestedAt: new Date("2026-12-07T18:00:00.000Z"),
      scheduledAt: new Date("2027-01-06T18:00:00.000Z"),
    });
    expect(authSessionStore.revokeAllUserSessions).toHaveBeenCalledWith({
      userId,
      accessRevocationTtlSeconds: 900,
    });
    expect(otpService.generateOpaqueToken).toHaveBeenCalledTimes(1);
    expect(otpService.hashToken).toHaveBeenCalledWith(rawToken);
    expect(erasureActionTokenStore.createToken).toHaveBeenCalledWith({
      userId,
      tokenHash,
      ttlSeconds: ERASURE_ACTION_TOKEN_TTL_SECONDS,
    });

    expect(result).toEqual({
      status: AccountStatus.INACTIVE,
      erasureStatus: "PENDING",
      erasureRequestedAt: "2026-12-07T18:00:00.000Z",
      erasureScheduledAt: "2027-01-06T18:00:00.000Z",
      erasureActionToken: rawToken,
    });
  });

  it("rejects empty userId without touching repository or Redis", async () => {
    await expect(useCase.execute({ userId: "   " })).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );

    expect(accountLifecycleRepository.requestAccountErasure).not.toHaveBeenCalled();
    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.createToken).not.toHaveBeenCalled();
  });

  it("propagates domain state restrictions without revoking sessions or creating action token", async () => {
    const requestedAt = new Date("2026-12-01T00:00:00.000Z");
    const scheduledAt = new Date("2026-12-31T00:00:00.000Z");

    for (const domainError of [
      new AccountInactiveException(),
      new AccountSuspendedException(),
      new AccountNotVerifiedException(),
      new AccountErasurePendingException(requestedAt, scheduledAt),
      new AccessTokenUnauthorizedException(),
    ]) {
      accountLifecycleRepository.requestAccountErasure.mockRejectedValueOnce(
        domainError,
      );

      await expect(useCase.execute({ userId })).rejects.toBe(domainError);
      expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(erasureActionTokenStore.createToken).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    }
  });

  it("handles database failure cleanly without touching Redis or logging sensitive material", async () => {
    const dbError = new Error("DB outage");
    accountLifecycleRepository.requestAccountErasure.mockRejectedValueOnce(
      dbError,
    );

    await expect(useCase.execute({ userId })).rejects.toBe(dbError);

    expect(authSessionStore.revokeAllUserSessions).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.createToken).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to initiate account erasure request in PostgreSQL",
      { userId, errorName: "Error" },
    );
  });

  it("stops safely when Redis session revocation fails post-commit without minting action token", async () => {
    const redisError = new Error("Redis session error");
    authSessionStore.revokeAllUserSessions.mockRejectedValueOnce(redisError);

    await expect(useCase.execute({ userId })).rejects.toBe(redisError);

    expect(otpService.generateOpaqueToken).not.toHaveBeenCalled();
    expect(erasureActionTokenStore.createToken).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to revoke user sessions in Redis after account erasure request",
      { userId, errorName: "Error" },
    );
  });

  it("fails safely without returning unstored token or logging raw token/hash when token creation fails", async () => {
    const tokenStoreError = new Error("Redis token write failed");
    erasureActionTokenStore.createToken.mockRejectedValueOnce(tokenStoreError);

    await expect(useCase.execute({ userId })).rejects.toBe(tokenStoreError);

    expect(logger.error).toHaveBeenCalledWith(
      "Failed to persist scoped erasureActionToken in Redis after account erasure request",
      { userId, errorName: "Error" },
    );

    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(rawToken);
    expect(logged).not.toContain(tokenHash);
  });
});
