import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { AuthenticateAccessTokenUseCase } from "../../src/application/use-cases/authenticate-access-token.use-case";
import { AdminReactivateUserUseCase } from "../../src/application/use-cases/admin-reactivate-user.use-case";
import { AdminSuspendUserUseCase } from "../../src/application/use-cases/admin-suspend-user.use-case";
import { LoginUseCase } from "../../src/application/use-cases/login.use-case";
import { RefreshTokenUseCase } from "../../src/application/use-cases/refresh-token.use-case";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountSuspendedException,
  InvalidAccountStateException,
} from "../../src/domain/exceptions/domain.exception";
import type {
  AdminSuspendUserInput,
  IAdminUserRepository,
} from "../../src/domain/repositories/admin-user.repository.interface";
import type { IUserRepository } from "../../src/domain/repositories/user.repository.interface";
import type { IPasswordHasher } from "../../src/application/interfaces/password-hasher.interface";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import { RedisErasureActionTokenStore } from "../../src/infrastructure/messaging/redis-erasure-action-token.store";
import { CryptoOtpService } from "../../src/infrastructure/security/crypto-otp.service";
import { JwtAuthTokenService } from "../../src/infrastructure/security/jwt-auth-token.service";
import {
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

describe("Admin Suspension & Reactivation Redis Session & Watermark Integration (Real Dedicated Redis)", () => {
  let ctx: RedisTestContext;
  let authSessionStore: RedisAuthSessionStore;
  let erasureActionTokenStore: RedisErasureActionTokenStore;
  let tokenService: JwtAuthTokenService;
  let otpService: CryptoOtpService;

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    authSessionStore = new RedisAuthSessionStore(ctx.redisClientService);
    erasureActionTokenStore = new RedisErasureActionTokenStore(
      ctx.redisClientService,
    );

    const jwtConfig = {
      get: (key: string): string | undefined => {
        switch (key) {
          case "NODE_ENV":
            return "test";
          case "OTP_HMAC_SECRET":
            return "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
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
    otpService = new CryptoOtpService(jwtConfig);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("revokes sessions and sets watermark on suspend, rejects old tokens after reactivation, and allows fresh login via minIssuedAtMs", async () => {
    const adminId = randomUUID();
    const userId = randomUUID();
    const email = `mod-${userId}@example.com`;
    let currentStatus = AccountStatus.ACTIVE;
    let blockedAt: Date | null = null;
    let blockedBy: string | null = null;
    let erasureRequestedAt: Date | null = null;
    let erasureCancelledAt: Date | null = null;

    const oldPair = await tokenService.issueAuthTokens({
      userId,
      role: UserRole.USER,
    });

    ctx.trackKeys(
      `auth:refresh:${userId}:${oldPair.familyId}`,
      `auth:user_families:${userId}`,
      `auth:revoked_user:${userId}`,
    );

    await expect(
      authSessionStore.storeRefreshSession({
        userId,
        familyId: oldPair.familyId,
        refreshTokenHash: oldPair.refreshTokenHash,
        ttlSeconds: oldPair.refreshExpiresInSeconds,
      }),
    ).resolves.toBe("STORED");

    const userRepository = {
      findForSessionById: jest.fn().mockImplementation(() =>
        Promise.resolve({
          userId,
          email,
          role: UserRole.USER,
          status: currentStatus,
          emailVerifiedAt: new Date("2026-12-10T08:00:00.000Z"),
        }),
      ),
      findForLoginByEmail: jest.fn().mockImplementation(() =>
        Promise.resolve({
          userId,
          email,
          passwordHash: "$argon2id$hash",
          role: UserRole.USER,
          status: currentStatus,
          emailVerifiedAt: new Date("2026-12-10T08:00:00.000Z"),
          erasureRequestedAt,
          erasureScheduledAt: null,
          erasureCompletedAt: null,
          userName: "mod_user",
          displayName: "Mod User",
        }),
      ),
    } as unknown as IUserRepository;

    const adminUserRepository: IAdminUserRepository = {
      listUsers: jest.fn(),
      suspendUser: jest.fn().mockImplementation((input: AdminSuspendUserInput) => {
        currentStatus = AccountStatus.BLOCKED;
        blockedAt = input.blockedAt;
        blockedBy = input.adminUserId;
        return Promise.resolve({
          userId: input.targetUserId,
          status: AccountStatus.BLOCKED,
          blockedAt: input.blockedAt,
          blockedBy: input.adminUserId,
        });
      }),
      reactivateUser: jest.fn().mockImplementation(() => {
        if (erasureRequestedAt !== null && erasureCancelledAt === null) {
          return Promise.reject(
            new InvalidAccountStateException(
              "Cannot reactivate an account with a pending erasure request.",
            ),
          );
        }
        currentStatus = AccountStatus.ACTIVE;
        blockedAt = null;
        blockedBy = null;
        return Promise.resolve({
          userId,
          status: AccountStatus.ACTIVE,
        });
      }),
    };

    const passwordHasher: jest.Mocked<Pick<IPasswordHasher, "verify">> = {
      verify: jest.fn().mockResolvedValue(true),
    };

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
    const loginUseCase = new LoginUseCase(
      userRepository,
      passwordHasher as unknown as IPasswordHasher,
      tokenService,
      authSessionStore,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );
    const suspendUseCase = new AdminSuspendUserUseCase(
      adminUserRepository,
      authSessionStore,
      tokenService,
      ctx.logger,
    );
    const reactivateUseCase = new AdminReactivateUserUseCase(
      adminUserRepository,
      ctx.logger,
    );

    // 1. Pre-suspension access token succeeds
    await expect(
      authenticateUseCase.execute({ accessToken: oldPair.accessToken }),
    ).resolves.toMatchObject({ userId, status: AccountStatus.ACTIVE });

    // 2. Admin suspends user -> refresh session deleted & watermark set in real Redis
    await expect(
      suspendUseCase.execute({
        targetUserId: userId,
        adminUserId: adminId,
        reason: "Abuse",
      }),
    ).resolves.toMatchObject({
      userId,
      status: AccountStatus.BLOCKED,
      blockedBy: adminId,
    });
    expect(blockedAt).toBeInstanceOf(Date);
    expect(blockedBy).toBe(adminId);

    await expect(
      ctx.inspectorClient.exists(
        `auth:refresh:${userId}:${oldPair.familyId}`,
        `auth:user_families:${userId}`,
      ),
    ).resolves.toBe(0);

    const revokedWatermarkBeforeReactivation =
      await authSessionStore.getUserRevocationTimestamp(userId);
    expect(revokedWatermarkBeforeReactivation).toBeGreaterThan(0);

    // Old access & refresh tokens are rejected while suspended
    await expect(
      authenticateUseCase.execute({ accessToken: oldPair.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      refreshUseCase.execute({ refreshToken: oldPair.refreshToken }),
    ).rejects.toBeInstanceOf(AccountSuspendedException);

    // 3. Pending erasure prevents reactivation
    erasureRequestedAt = new Date();
    erasureCancelledAt = null;
    await expect(
      reactivateUseCase.execute({ targetUserId: userId, adminUserId: adminId }),
    ).rejects.toBeInstanceOf(InvalidAccountStateException);
    erasureRequestedAt = null;

    // Refresh on BLOCKED above re-asserted revocation; capture exact watermark right before reactivation
    const watermarkBeforeReactivation =
      await authSessionStore.getUserRevocationTimestamp(userId);
    expect(watermarkBeforeReactivation).toBeGreaterThanOrEqual(
      revokedWatermarkBeforeReactivation as number,
    );

    // 4. Admin reactivates user -> watermark is PRESERVED in Redis
    await expect(
      reactivateUseCase.execute({ targetUserId: userId, adminUserId: adminId }),
    ).resolves.toEqual({ userId, status: AccountStatus.ACTIVE });

    const watermarkAfterReactivation =
      await authSessionStore.getUserRevocationTimestamp(userId);
    expect(watermarkAfterReactivation).toBe(watermarkBeforeReactivation);

    // Old pre-suspension access & refresh tokens STAY rejected after reactivation
    await expect(
      authenticateUseCase.execute({ accessToken: oldPair.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    await expect(
      refreshUseCase.execute({ refreshToken: oldPair.refreshToken }),
    ).rejects.toThrow();

    // 5. Fresh login after reactivation uses minIssuedAtMs > watermark and succeeds
    const freshLogin = await loginUseCase.execute({
      email,
      password: "StrongPassword!123",
    });

    const freshRefreshClaims = await tokenService.verifyRefreshToken(
      freshLogin.refreshToken,
    );
    expect(freshRefreshClaims.status).toBe("VALID");
    if (freshRefreshClaims.status === "VALID") {
      ctx.trackKeys(`auth:refresh:${userId}:${freshRefreshClaims.claims.familyId}`);
    }

    await expect(
      authenticateUseCase.execute({
        accessToken: freshLogin.response.accessToken,
      }),
    ).resolves.toMatchObject({ userId, status: AccountStatus.ACTIVE });
  });
});
