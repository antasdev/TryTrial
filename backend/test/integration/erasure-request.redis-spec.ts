import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { createHash, randomUUID } from "node:crypto";
import { AuthenticateAccessTokenUseCase } from "../../src/application/use-cases/authenticate-access-token.use-case";
import { CancelAccountErasureUseCase } from "../../src/application/use-cases/cancel-account-erasure.use-case";
import { GetAccountErasureStatusUseCase } from "../../src/application/use-cases/get-account-erasure-status.use-case";
import { LoginUseCase } from "../../src/application/use-cases/login.use-case";
import { RequestAccountErasureUseCase } from "../../src/application/use-cases/request-account-erasure.use-case";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountErasurePendingException,
  ErasureCancellationExpiredException,
  ErasureCancellationFinalizationException,
  VerificationTokenInvalidException,
} from "../../src/domain/exceptions/domain.exception";
import type {
  CancelAccountErasureInput,
  IAccountLifecycleRepository,
  RequestAccountErasureInput,
} from "../../src/domain/repositories/account-lifecycle.repository.interface";
import type { IUserRepository } from "../../src/domain/repositories/user.repository.interface";
import type { IPasswordHasher } from "../../src/application/interfaces/password-hasher.interface";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import { RedisErasureActionTokenStore } from "../../src/infrastructure/messaging/redis-erasure-action-token.store";
import { CryptoOtpService } from "../../src/infrastructure/security/crypto-otp.service";
import { JwtAuthTokenService } from "../../src/infrastructure/security/jwt-auth-token.service";
import {
  createIndependentStores,
  createRedisTestContext,
  waitForRedisKeyExpiry,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

describe("RequestAccountErasure Redis Session & Action Token Integration (Real Dedicated Redis)", () => {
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

    const testConfig = {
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

    tokenService = new JwtAuthTokenService(new JwtService(), testConfig);
    otpService = new CryptoOtpService(testConfig);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("revokes sessions/access tokens and persists only SHA-256 hash of erasureActionToken with 900s TTL in Redis", async () => {
    const userId = randomUUID();
    let currentStatus = AccountStatus.ACTIVE;
    let storedTimestamps: {
      erasureRequestedAt: Date | null;
      erasureScheduledAt: Date | null;
      erasureCancelledAt: Date | null;
      erasureCompletedAt: Date | null;
    } = {
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    };

    const pair = await tokenService.issueAuthTokens({
      userId,
      role: UserRole.USER,
    });

    ctx.trackKeys(
      `auth:refresh:${userId}:${pair.familyId}`,
      `auth:user_families:${userId}`,
      `auth:revoked_user:${userId}`,
    );

    await expect(
      authSessionStore.storeRefreshSession({
        userId,
        familyId: pair.familyId,
        refreshTokenHash: pair.refreshTokenHash,
        ttlSeconds: pair.refreshExpiresInSeconds,
      }),
    ).resolves.toBe("STORED");

    const accountLifecycleRepository: IAccountLifecycleRepository = {
      deactivateOwnAccount: jest.fn(),
      requestAccountErasure: jest.fn().mockImplementation(
        (input: RequestAccountErasureInput) => {
          currentStatus = AccountStatus.INACTIVE;
          storedTimestamps = {
            erasureRequestedAt: input.requestedAt,
            erasureScheduledAt: input.scheduledAt,
            erasureCancelledAt: null,
            erasureCompletedAt: null,
          };
          return Promise.resolve({
            userId: input.userId,
            status: AccountStatus.INACTIVE,
            erasureRequestedAt: input.requestedAt,
            erasureScheduledAt: input.scheduledAt,
          });
        },
      ),
      findErasureStatusByUserId: jest.fn().mockImplementation(() =>
        Promise.resolve({ ...storedTimestamps }),
      ),
      cancelAccountErasure: jest.fn().mockImplementation(
        (input: CancelAccountErasureInput) => {
          currentStatus = AccountStatus.ACTIVE;
          storedTimestamps = {
            ...storedTimestamps,
            erasureScheduledAt: null,
            erasureCancelledAt: input.cancelledAt,
          };
          return Promise.resolve({
            userId: input.userId,
            accountStatus: AccountStatus.ACTIVE,
            erasureCancelledAt: input.cancelledAt,
          });
        },
      ),
    };

    const userRepository = {
      findForSessionById: jest.fn().mockImplementation(() =>
        Promise.resolve({
          userId,
          email: `erasure-${userId}@example.com`,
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
    const erasureRequestUseCase = new RequestAccountErasureUseCase(
      accountLifecycleRepository,
      authSessionStore,
      tokenService,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );

    const outcome = await erasureRequestUseCase.execute({ userId });
    const expectedHash = createHash("sha256")
      .update(outcome.erasureActionToken)
      .digest("hex");

    ctx.trackKeys(
      `auth:erasure_action:${expectedHash}`,
      `auth:erasure_action:lock:${expectedHash}`,
      `auth:erasure_action:${outcome.erasureActionToken}`,
    );

    // Raw token never stored; hash stored with ~900s TTL and resolves userId
    await expect(
      ctx.inspectorClient.exists(
        `auth:erasure_action:${outcome.erasureActionToken}`,
      ),
    ).resolves.toBe(0);

    const storedPayload = await ctx.inspectorClient.get(
      `auth:erasure_action:${expectedHash}`,
    );
    expect(storedPayload).toBeTruthy();
    expect(storedPayload).not.toContain(outcome.erasureActionToken);

    const tokenTtl = await ctx.inspectorClient.ttl(
      `auth:erasure_action:${expectedHash}`,
    );
    expect(tokenTtl).toBeGreaterThan(850);
    expect(tokenTtl).toBeLessThanOrEqual(900);

    await expect(erasureActionTokenStore.findToken(expectedHash)).resolves.toEqual({
      userId,
    });

    // Existing refresh sessions deleted & access token invalidated
    await expect(
      ctx.inspectorClient.exists(
        `auth:refresh:${userId}:${pair.familyId}`,
        `auth:user_families:${userId}`,
      ),
    ).resolves.toBe(0);

    await expect(
      authenticateUseCase.execute({ accessToken: pair.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    // Non-consuming status lookup against real Redis keeps token payload & TTL untouched
    const statusUseCase = new GetAccountErasureStatusUseCase(
      accountLifecycleRepository,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );
    const pttlBefore = await ctx.inspectorClient.pttl(
      `auth:erasure_action:${expectedHash}`,
    );

    const status1 = await statusUseCase.execute({
      erasureActionToken: outcome.erasureActionToken,
    });
    const status2 = await statusUseCase.execute({
      erasureActionToken: outcome.erasureActionToken,
    });

    expect(status1).toEqual({
      erasureStatus: "PENDING",
      erasureRequestedAt: outcome.erasureRequestedAt,
      erasureScheduledAt: outcome.erasureScheduledAt,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });
    expect(status2).toEqual(status1);

    expect(await ctx.inspectorClient.get(`auth:erasure_action:${expectedHash}`)).toBe(
      storedPayload,
    );
    expect(
      await ctx.inspectorClient.exists(`auth:erasure_action:lock:${expectedHash}`),
    ).toBe(0);
    const pttlAfter = await ctx.inspectorClient.pttl(
      `auth:erasure_action:${expectedHash}`,
    );
    expect(pttlAfter).toBeGreaterThan(0);
    expect(pttlAfter).toBeLessThanOrEqual(pttlBefore);

    // Cancellation consumes token atomically and preserves pre-erasure session revocation
    const cancelUseCase = new CancelAccountErasureUseCase(
      accountLifecycleRepository,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );

    // Concurrent cancellations on the same token: only one wins and consumes the token
    const independent = await createIndependentStores(
      2,
      (clientService) => new RedisErasureActionTokenStore(clientService),
    );
    try {
      const cancelA = new CancelAccountErasureUseCase(
        accountLifecycleRepository,
        otpService,
        independent.stores[0],
        ctx.logger,
      );
      const cancelB = new CancelAccountErasureUseCase(
        accountLifecycleRepository,
        otpService,
        independent.stores[1],
        ctx.logger,
      );

      const [r1, r2] = await Promise.allSettled([
        cancelA.execute({ erasureActionToken: outcome.erasureActionToken }),
        cancelB.execute({ erasureActionToken: outcome.erasureActionToken }),
      ]);

      const successes = [r1, r2].filter((r) => r.status === "fulfilled");
      const failures = [r1, r2].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected",
      );
      expect(successes).toHaveLength(1);
      expect(successes[0]?.value).toMatchObject({
        erasureStatus: "CANCELLED",
        accountStatus: AccountStatus.ACTIVE,
      });
      expect(failures).toHaveLength(1);
      expect(failures[0]?.reason).toBeInstanceOf(
        VerificationTokenInvalidException,
      );
    } finally {
      await independent.close();
    }

    // Token & lock deleted in Redis after commit
    await expect(
      ctx.inspectorClient.exists(
        `auth:erasure_action:${expectedHash}`,
        `auth:erasure_action:lock:${expectedHash}`,
      ),
    ).resolves.toBe(0);

    // Pre-erasure access token remains revoked even after cancellation
    await expect(
      authenticateUseCase.execute({ accessToken: pair.accessToken }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    // New login minting after revocation watermark succeeds cleanly
    const freshPair = await tokenService.issueAuthTokens({
      userId,
      role: UserRole.USER,
      minIssuedAtMs: Date.now() + 50,
    });
    await expect(
      authenticateUseCase.execute({ accessToken: freshPair.accessToken }),
    ).resolves.toMatchObject({ userId, status: AccountStatus.ACTIVE });

    // Failed DB cancellation releases Redis reservation, allowing a subsequent cancel
    const retryRaw = otpService.generateOpaqueToken();
    const retryHash = otpService.hashToken(retryRaw);
    ctx.trackKeys(
      `auth:erasure_action:${retryHash}`,
      `auth:erasure_action:lock:${retryHash}`,
    );
    await erasureActionTokenStore.createToken({ userId, tokenHash: retryHash });

    (accountLifecycleRepository.cancelAccountErasure as jest.Mock).mockRejectedValueOnce(
      new ErasureCancellationExpiredException(),
    );
    await expect(
      cancelUseCase.execute({ erasureActionToken: retryRaw }),
    ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);
    expect(
      await ctx.inspectorClient.exists(`auth:erasure_action:lock:${retryHash}`),
    ).toBe(0);

    await expect(
      cancelUseCase.execute({ erasureActionToken: retryRaw }),
    ).resolves.toMatchObject({ erasureStatus: "CANCELLED" });

    // Post-commit Redis finalization failure still fails explicitly with 503 SERVICE_UNAVAILABLE
    const slowRaw = otpService.generateOpaqueToken();
    const slowHash = otpService.hashToken(slowRaw);
    ctx.trackKeys(
      `auth:erasure_action:${slowHash}`,
      `auth:erasure_action:lock:${slowHash}`,
    );
    await erasureActionTokenStore.createToken({ userId, tokenHash: slowHash });

    const postCommitFailUseCase = new CancelAccountErasureUseCase(
      {
        ...accountLifecycleRepository,
        cancelAccountErasure: jest.fn().mockImplementation(async (input: CancelAccountErasureInput) => {
          if (input.confirmReservation) {
            expect(await input.confirmReservation()).toBe(true);
          }
          // Force lease key loss AFTER pre-commit confirm and PG commit
          await ctx.inspectorClient.del(`auth:erasure_action:lock:${slowHash}`);
          return {
            userId: input.userId,
            accountStatus: AccountStatus.ACTIVE,
            erasureCancelledAt: input.cancelledAt,
          };
        }),
      },
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );
    await expect(
      postCommitFailUseCase.execute({ erasureActionToken: slowRaw }),
    ).rejects.toBeInstanceOf(ErasureCancellationFinalizationException);

    // Delayed DB transaction exceeding initial short lease stays protected by active heartbeat renewal
    const delayedRaw = otpService.generateOpaqueToken();
    const delayedHash = otpService.hashToken(delayedRaw);
    ctx.trackKeys(
      `auth:erasure_action:${delayedHash}`,
      `auth:erasure_action:lock:${delayedHash}`,
    );
    await erasureActionTokenStore.createToken({ userId, tokenHash: delayedHash });

    const competingStore = await createIndependentStores(
      1,
      (clientService) => new RedisErasureActionTokenStore(clientService),
    );
    try {
      const delayedUseCase = new CancelAccountErasureUseCase(
        {
          ...accountLifecycleRepository,
          cancelAccountErasure: jest.fn().mockImplementation(async (input: CancelAccountErasureInput) => {
            // Exceed initial 300ms lease while heartbeat (80ms) renews it
            await new Promise((resolve) => setTimeout(resolve, 420));

            // Concurrent Request B must still see IN_PROGRESS after >300ms
            const concurrentAttempt = new CancelAccountErasureUseCase(
              accountLifecycleRepository,
              otpService,
              competingStore.stores[0],
              ctx.logger,
            );
            await expect(
              concurrentAttempt.execute({ erasureActionToken: delayedRaw }),
            ).rejects.toBeInstanceOf(VerificationTokenInvalidException);

            if (input.confirmReservation) {
              expect(await input.confirmReservation()).toBe(true);
            }

            return {
              userId: input.userId,
              accountStatus: AccountStatus.ACTIVE,
              erasureCancelledAt: input.cancelledAt,
            };
          }),
        },
        otpService,
        erasureActionTokenStore,
        ctx.logger,
        { lockTtlMs: 300, lockRenewalIntervalMs: 80 },
      );

      await expect(
        delayedUseCase.execute({ erasureActionToken: delayedRaw }),
      ).resolves.toMatchObject({
        erasureStatus: "CANCELLED",
        accountStatus: AccountStatus.ACTIVE,
      });

      await expect(
        ctx.inspectorClient.exists(
          `auth:erasure_action:${delayedHash}`,
          `auth:erasure_action:lock:${delayedHash}`,
        ),
      ).resolves.toBe(0);

      // If lease actually expires & Request B acquires lock BEFORE Request A writes PG, Request A aborts cleanly before DB update
      const raceRaw = otpService.generateOpaqueToken();
      const raceHash = otpService.hashToken(raceRaw);
      ctx.trackKeys(
        `auth:erasure_action:${raceHash}`,
        `auth:erasure_action:lock:${raceHash}`,
      );
      await erasureActionTokenStore.createToken({ userId, tokenHash: raceHash });

      let dbMutatedByA = false;
      const requestA = new CancelAccountErasureUseCase(
        {
          ...accountLifecycleRepository,
          cancelAccountErasure: jest.fn().mockImplementation(async (input: CancelAccountErasureInput) => {
            // Wait out initial 200ms lease with renewal disabled (longer interval than TTL)
            await new Promise((resolve) => setTimeout(resolve, 260));
            // Request B steals expired lease before Request A confirms ownership
            await expect(
              competingStore.stores[0].reserveForCancellation({
                tokenHash: raceHash,
                lockToken: "request-b-lock",
                lockTtlMs: 5_000,
              }),
            ).resolves.toEqual({ status: "RESERVED", userId });

            if (input.confirmReservation && !(await input.confirmReservation())) {
              throw new VerificationTokenInvalidException();
            }

            dbMutatedByA = true;
            return {
              userId: input.userId,
              accountStatus: AccountStatus.ACTIVE,
              erasureCancelledAt: input.cancelledAt,
            };
          }),
        },
        otpService,
        erasureActionTokenStore,
        ctx.logger,
        { lockTtlMs: 200, lockRenewalIntervalMs: 5_000 },
      );

      await expect(
        requestA.execute({ erasureActionToken: raceRaw }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
      expect(dbMutatedByA).toBe(false);

      // Request B's lock remains intact and Request B can complete cleanly
      await expect(
        competingStore.stores[0].commitReservation({
          tokenHash: raceHash,
          lockToken: "request-b-lock",
        }),
      ).resolves.toBe(true);
    } finally {
      await competingStore.close();
    }

    await expect(
      waitForRedisKeyExpiry(ctx.inspectorClient, `auth:erasure_action:lock:${slowHash}`, 1000),
    ).resolves.toBeUndefined();
  });

  it("issues fresh erasureActionToken on pending-erasure LoginUseCase into real Redis usable by status and cancel use cases", async () => {
    const userId = randomUUID();
    const requestedAt = new Date(Date.now() - 24 * 3600 * 1000);
    const scheduledAt = new Date(Date.now() + 29 * 24 * 3600 * 1000);
    let status = AccountStatus.INACTIVE;
    let cancelledAt: Date | null = null;

    const userRepository = {
      findForLoginByEmail: jest.fn().mockImplementation(() =>
        Promise.resolve({
          userId,
          email: "pending-login@example.com",
          passwordHash: "$argon2id$hash",
          role: UserRole.USER,
          status,
          emailVerifiedAt: new Date(Date.now() - 48 * 3600 * 1000),
          erasureRequestedAt: status === AccountStatus.INACTIVE ? requestedAt : null,
          erasureScheduledAt: status === AccountStatus.INACTIVE ? scheduledAt : null,
          erasureCompletedAt: null,
          userName: "pending_user",
          displayName: "Pending User",
        }),
      ),
    } as unknown as IUserRepository;

    const passwordHasher: jest.Mocked<Pick<IPasswordHasher, "verify">> = {
      verify: jest.fn().mockResolvedValue(true),
    };

    const loginUseCase = new LoginUseCase(
      userRepository,
      passwordHasher as unknown as IPasswordHasher,
      tokenService,
      authSessionStore,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );

    const statusUseCase = new GetAccountErasureStatusUseCase(
      {
        findErasureStatusByUserId: jest.fn().mockImplementation(() =>
          Promise.resolve({
            erasureRequestedAt: status === AccountStatus.INACTIVE ? requestedAt : null,
            erasureScheduledAt: status === AccountStatus.INACTIVE ? scheduledAt : null,
            erasureCancelledAt: cancelledAt,
            erasureCompletedAt: null,
          }),
        ),
      } as unknown as IAccountLifecycleRepository,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );

    const cancelUseCase = new CancelAccountErasureUseCase(
      {
        cancelAccountErasure: jest.fn().mockImplementation((input: CancelAccountErasureInput) => {
          status = AccountStatus.ACTIVE;
          cancelledAt = input.cancelledAt;
          return Promise.resolve({
            userId: input.userId,
            accountStatus: AccountStatus.ACTIVE,
            erasureCancelledAt: input.cancelledAt,
          });
        }),
      } as unknown as IAccountLifecycleRepository,
      otpService,
      erasureActionTokenStore,
      ctx.logger,
    );

    let thrown: unknown;
    try {
      await loginUseCase.execute({
        email: "pending-login@example.com",
        password: "StrongPassword!123",
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AccountErasurePendingException);
    const token1 = (
      (thrown as AccountErasurePendingException).details as
        | Record<string, unknown>
        | undefined
    )?.erasureActionToken as string;
    expect(token1).toBeTruthy();

    const hash1 = createHash("sha256").update(token1).digest("hex");
    ctx.trackKeys(
      `auth:erasure_action:${hash1}`,
      `auth:erasure_action:lock:${hash1}`,
    );

    expect(await ctx.inspectorClient.exists(`auth:erasure_action:${token1}`)).toBe(
      0,
    );
    expect(await ctx.inspectorClient.exists(`auth:erasure_action:${hash1}`)).toBe(
      1,
    );
    const ttl1 = await ctx.inspectorClient.ttl(`auth:erasure_action:${hash1}`);
    expect(ttl1).toBeGreaterThan(850);
    expect(ttl1).toBeLessThanOrEqual(900);

    // Repeated login issues another independent token without invalidating token1
    let thrown2: unknown;
    try {
      await loginUseCase.execute({
        email: "pending-login@example.com",
        password: "StrongPassword!123",
      });
    } catch (error) {
      thrown2 = error;
    }
    const token2 = (
      (thrown2 as AccountErasurePendingException).details as
        | Record<string, unknown>
        | undefined
    )?.erasureActionToken as string;
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);

    const hash2 = createHash("sha256").update(token2).digest("hex");
    ctx.trackKeys(
      `auth:erasure_action:${hash2}`,
      `auth:erasure_action:lock:${hash2}`,
    );

    await expect(
      statusUseCase.execute({ erasureActionToken: token1 }),
    ).resolves.toMatchObject({
      erasureStatus: "PENDING",
    });

    await expect(
      cancelUseCase.execute({ erasureActionToken: token2 }),
    ).resolves.toMatchObject({
      erasureStatus: "CANCELLED",
      accountStatus: AccountStatus.ACTIVE,
    });

    expect(await ctx.inspectorClient.exists(`auth:erasure_action:${hash2}`)).toBe(
      0,
    );
  });
});
