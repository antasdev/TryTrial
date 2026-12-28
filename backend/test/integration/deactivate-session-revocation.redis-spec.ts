import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { AuthenticateAccessTokenUseCase } from "../../src/application/use-cases/authenticate-access-token.use-case";
import { DeactivateOwnAccountUseCase } from "../../src/application/use-cases/deactivate-own-account.use-case";
import { RefreshTokenUseCase } from "../../src/application/use-cases/refresh-token.use-case";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountInactiveException,
} from "../../src/domain/exceptions/domain.exception";
import type { IAccountLifecycleRepository } from "../../src/domain/repositories/account-lifecycle.repository.interface";
import type { IUserRepository } from "../../src/domain/repositories/user.repository.interface";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import { JwtAuthTokenService } from "../../src/infrastructure/security/jwt-auth-token.service";
import {
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

describe("DeactivateOwnAccount Session & Access-Token Revocation (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let authSessionStore: RedisAuthSessionStore;
  let tokenService: JwtAuthTokenService;

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    authSessionStore = new RedisAuthSessionStore(ctx.redisClientService);

    const jwtConfig = {
      get: (key: string): string | undefined => {
        switch (key) {
          case "NODE_ENV":
            return "test";
          case "JWT_ACCESS_SECRET":
            return "redis-test-access-secret-minimum-32-chars-11111";
          case "JWT_REFRESH_SECRET":
            return "redis-test-refresh-secret-minimum-32-chars-22222";
          case "JWT_ACCESS_EXPIRES_IN":
            return "15m";
          case "JWT_REFRESH_EXPIRES_IN":
            return "7d";
          default:
            return undefined;
        }
      },
    } as unknown as ConfigService;

    tokenService = new JwtAuthTokenService(new JwtService(), jwtConfig);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("deletes all user refresh sessions and immediately rejects previously issued access & refresh tokens in real Redis", async () => {
    const userId = randomUUID();
    let currentStatus = AccountStatus.ACTIVE;

    const pair1 = await tokenService.issueAuthTokens({
      userId,
      role: UserRole.USER,
    });
    const pair2 = await tokenService.issueAuthTokens({
      userId,
      role: UserRole.USER,
    });

    ctx.trackKeys(
      `auth:refresh:${userId}:${pair1.familyId}`,
      `auth:refresh:${userId}:${pair2.familyId}`,
      `auth:user_families:${userId}`,
      `auth:revoked_user:${userId}`,
    );

    await expect(
      authSessionStore.storeRefreshSession({
        userId,
        familyId: pair1.familyId,
        refreshTokenHash: pair1.refreshTokenHash,
        ttlSeconds: pair1.refreshExpiresInSeconds,
      }),
    ).resolves.toBe("STORED");

    await expect(
      authSessionStore.storeRefreshSession({
        userId,
        familyId: pair2.familyId,
        refreshTokenHash: pair2.refreshTokenHash,
        ttlSeconds: pair2.refreshExpiresInSeconds,
      }),
    ).resolves.toBe("STORED");

    const accountLifecycleRepository: IAccountLifecycleRepository = {
      deactivateOwnAccount: jest.fn().mockImplementation(() => {
        currentStatus = AccountStatus.INACTIVE;
        return Promise.resolve({ userId, status: AccountStatus.INACTIVE });
      }),
      requestAccountErasure: jest.fn(),
      findErasureStatusByUserId: jest.fn(),
      cancelAccountErasure: jest.fn(),
    };

    const userRepository = {
      findForSessionById: jest.fn().mockImplementation(() =>
        Promise.resolve({
          userId,
          email: `deactivate-${userId}@example.com`,
          role: UserRole.USER,
          status: currentStatus,
          emailVerifiedAt: new Date("2026-12-10T08:00:00.000Z"),
        }),
      ),
    } as unknown as IUserRepository;

    const authenticateUseCase = new AuthenticateAccessTokenUseCase(
      tokenService,
      authSessionStore,
      userRepository,
      ctx.logger,
    );
    const refreshUseCase = new RefreshTokenUseCase(
      userRepository,
      tokenService,
      authSessionStore,
      ctx.logger,
    );
    const deactivateUseCase = new DeactivateOwnAccountUseCase(
      accountLifecycleRepository,
      authSessionStore,
      tokenService,
      ctx.logger,
    );

    // Pre-deactivation: access token authenticates cleanly
    await expect(
      authenticateUseCase.execute({ accessToken: pair1.accessToken }),
    ).resolves.toMatchObject({ userId, status: AccountStatus.ACTIVE });

    // Execute deactivation
    await expect(deactivateUseCase.execute({ userId })).resolves.toEqual({
      status: AccountStatus.INACTIVE,
    });

    // Real Redis keys verified: sessions deleted, revocation watermark set with ~900s TTL
    await expect(
      ctx.inspectorClient.exists(
        `auth:refresh:${userId}:${pair1.familyId}`,
        `auth:refresh:${userId}:${pair2.familyId}`,
        `auth:user_families:${userId}`,
      ),
    ).resolves.toBe(0);

    const revokedTtl = await ctx.inspectorClient.ttl(
      `auth:revoked_user:${userId}`,
    );
    expect(revokedTtl).toBeGreaterThan(850);
    expect(revokedTtl).toBeLessThanOrEqual(900);

    // Previously issued access tokens immediately rejected via Redis watermark
    await expect(
      authenticateUseCase.execute({ accessToken: pair1.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      authenticateUseCase.execute({ accessToken: pair2.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    // Refresh tokens rejected safely
    await expect(
      refreshUseCase.execute({ refreshToken: pair1.refreshToken }),
    ).rejects.toBeInstanceOf(AccountInactiveException);
  });
});
