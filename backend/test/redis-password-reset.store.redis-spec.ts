import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import { createHash, randomUUID } from "node:crypto";
import type { IAppLogger } from "../src/application/interfaces/app-logger.interface";
import { RedisClientService } from "../src/infrastructure/messaging/redis-client.service";
import { RedisPasswordResetStore } from "../src/infrastructure/messaging/redis-password-reset.store";

const dedicatedRedisUrl = process.env.REDIS_TEST_URL?.trim();
const runIfDedicatedRedis = dedicatedRedisUrl ? describe : describe.skip;

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

runIfDedicatedRedis(
  "RedisPasswordResetStore (Real Dedicated Redis Integration)",
  () => {
    let redisClientService: RedisClientService;
    let passwordResetStore: RedisPasswordResetStore;
    let inspectorClient: Redis;
    const keysToDelete = new Set<string>();

    const trackTestScope = (
      userId: string,
      emailHash: string,
      hashes: string[],
    ) => {
      keysToDelete.add(`auth:password_reset:user:${userId}`);
      keysToDelete.add(`auth:password_reset:cooldown:${emailHash}`);
      keysToDelete.add(`auth:password_reset:quota:${emailHash}`);
      for (const tokenHash of hashes) {
        keysToDelete.add(`auth:password_reset:token:${tokenHash}`);
        keysToDelete.add(`auth:password_reset:lock:${tokenHash}`);
      }
    };

    beforeAll(async () => {
      const config = {
        get: (key: string): string | undefined => {
          const map: Record<string, string | undefined> = {
            NODE_ENV: "development",
            REDIS_URL: dedicatedRedisUrl,
          };
          return map[key];
        },
      } as unknown as ConfigService;

      const logger: IAppLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      };

      redisClientService = new RedisClientService(config, logger);
      redisClientService.onModuleInit();
      passwordResetStore = new RedisPasswordResetStore(redisClientService);
      inspectorClient = new Redis(dedicatedRedisUrl as string, {
        maxRetriesPerRequest: 2,
      });
      await inspectorClient.ping();
    });

    afterEach(async () => {
      if (keysToDelete.size > 0) {
        // Delete ONLY keys created by this test run; never FLUSHDB/FLUSHALL.
        await inspectorClient.del(...Array.from(keysToDelete));
        keysToDelete.clear();
      }
    });

    afterAll(async () => {
      await redisClientService?.onModuleDestroy();
      await inspectorClient?.quit();
    });

    it("executes issuance, superseding PENDING tokens, concurrent reservation, release, lock validation, and consumption", async () => {
      const scope = randomUUID();
      const userId = `redis-test-user-${scope}`;
      const emailHash = sha256(`test-${scope}@example.com`);
      const tokenHashA = sha256(`raw-a-${scope}`);
      const tokenHashB = sha256(`raw-b-${scope}`);
      trackTestScope(userId, emailHash, [tokenHashA, tokenHashB]);

      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash: tokenHashA,
        ttlSeconds: 120,
      });

      // Issuing token B supersedes PENDING token A
      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash: tokenHashB,
        ttlSeconds: 120,
      });

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHashA,
          lockToken: `lock-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "MISSING" });

      // Concurrent reservation on token B: strictly one RESERVED, rest IN_PROGRESS
      const lock1 = `lock-1-${scope}`;
      const lock2 = `lock-2-${scope}`;
      const [res1, res2] = await Promise.all([
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHashB,
          lockToken: lock1,
          lockTtlMs: 15_000,
        }),
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHashB,
          lockToken: lock2,
          lockTtlMs: 15_000,
        }),
      ]);

      const reservedWinnerLock =
        res1.status === "RESERVED"
          ? lock1
          : res2.status === "RESERVED"
            ? lock2
            : "";
      expect(reservedWinnerLock).not.toBe("");
      expect([res1.status, res2.status].sort()).toEqual([
        "IN_PROGRESS",
        "RESERVED",
      ]);

      // Release after PostgreSQL failure reverts back to PENDING so user can retry
      await passwordResetStore.releaseResetTokenReservation(
        tokenHashB,
        reservedWinnerLock,
      );

      const lockRetry = `lock-retry-${scope}`;
      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHashB,
          lockToken: lockRetry,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "RESERVED", userId });

      // Wrong lockToken cannot consume the token
      await expect(
        passwordResetStore.consumeResetToken(tokenHashB, userId, "wrong-lock"),
      ).resolves.toBe(false);

      // Matching lockToken consumes cleanly
      await expect(
        passwordResetStore.consumeResetToken(tokenHashB, userId, lockRetry),
      ).resolves.toBe(true);

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHashB,
          lockToken: `lock-after-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "CONSUMED" });
    });

    it("prevents a superseded COMMITTING token from completing before DB commit while preserving cooldown/quota on rollback", async () => {
      const scope = randomUUID();
      const userId = `redis-sup-${scope}`;
      const emailHash = sha256(`sup-${scope}@example.com`);
      const tokenHash1 = sha256(`sup-1-${scope}`);
      const tokenHash2 = sha256(`sup-2-${scope}`);
      const lock1 = `lock-sup-1-${scope}`;
      trackTestScope(userId, emailHash, [tokenHash1, tokenHash2]);

      await expect(
        passwordResetStore.checkAndRecordCooldown({
          emailHash,
          cooldownSeconds: 60,
          maxRequestsPerHour: 5,
          hourlyWindowSeconds: 3600,
        }),
      ).resolves.toEqual({ status: "ALLOWED" });

      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash: tokenHash1,
        ttlSeconds: 120,
      });

      // Worker 1 reserves token 1
      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHash1,
          lockToken: lock1,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "RESERVED", userId });

      // User requests token 2 while Worker 1 is still pre-commit
      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash: tokenHash2,
        ttlSeconds: 120,
      });

      // Pre-commit confirmation fails because token 1 was superseded
      await expect(
        passwordResetStore.confirmResetTokenReservation(tokenHash1, lock1),
      ).resolves.toBe(false);

      // Releasing superseded reservation deletes token 1 instead of reverting to PENDING
      await passwordResetStore.releaseResetTokenReservation(tokenHash1, lock1);
      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash: tokenHash1,
          lockToken: `lock-again-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "MISSING" });

      // Rolling back token 2 on SMTP failure deletes token 2 ONLY and preserves cooldown
      await passwordResetStore.rollbackIssuedToken(
        tokenHash2,
        userId,
        emailHash,
      );
      const cooldownOutcome = await passwordResetStore.checkAndRecordCooldown({
        emailHash,
        cooldownSeconds: 60,
        maxRequestsPerHour: 5,
        hourlyWindowSeconds: 3600,
      });
      expect(cooldownOutcome.status).toBe("COOLDOWN_ACTIVE");
    });

    it("expires tokens after TTL", async () => {
      const scope = randomUUID();
      const userId = `redis-exp-${scope}`;
      const emailHash = sha256(`exp-${scope}@example.com`);
      const tokenHash = sha256(`exp-tok-${scope}`);
      trackTestScope(userId, emailHash, [tokenHash]);

      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash,
        ttlSeconds: 1,
      });

      await new Promise((resolve) => setTimeout(resolve, 1150));

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash,
          lockToken: `lock-exp-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "MISSING" });
    });

    it("enforces HOURLY_LIMIT_EXCEEDED and preserves hourly quota across SMTP rollback", async () => {
      const scope = randomUUID();
      const userId = `redis-quota-${scope}`;
      const emailHash = sha256(`quota-${scope}@example.com`);
      const tokenHash = sha256(`quota-tok-${scope}`);
      trackTestScope(userId, emailHash, [tokenHash]);

      await expect(
        passwordResetStore.checkAndRecordCooldown({
          emailHash,
          cooldownSeconds: 0,
          maxRequestsPerHour: 2,
          hourlyWindowSeconds: 3600,
        }),
      ).resolves.toEqual({ status: "ALLOWED" });

      await expect(
        passwordResetStore.checkAndRecordCooldown({
          emailHash,
          cooldownSeconds: 0,
          maxRequestsPerHour: 2,
          hourlyWindowSeconds: 3600,
        }),
      ).resolves.toEqual({ status: "ALLOWED" });

      const exceeded = await passwordResetStore.checkAndRecordCooldown({
        emailHash,
        cooldownSeconds: 0,
        maxRequestsPerHour: 2,
        hourlyWindowSeconds: 3600,
      });
      expect(exceeded.status).toBe("HOURLY_LIMIT_EXCEEDED");
      if (exceeded.status === "HOURLY_LIMIT_EXCEEDED") {
        expect(exceeded.retryAfterSeconds).toBeGreaterThan(0);
        expect(exceeded.retryAfterSeconds).toBeLessThanOrEqual(3600);
      }

      // Rolling back an issued token must not reset the hourly quota counter
      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash,
        ttlSeconds: 120,
      });
      await passwordResetStore.rollbackIssuedToken(
        tokenHash,
        userId,
        emailHash,
      );

      const stillExceeded = await passwordResetStore.checkAndRecordCooldown({
        emailHash,
        cooldownSeconds: 0,
        maxRequestsPerHour: 2,
        hourlyWindowSeconds: 3600,
      });
      expect(stillExceeded.status).toBe("HOURLY_LIMIT_EXCEEDED");
    });

    it("rejects reservation release with an incorrect lock token and preserves the active lock", async () => {
      const scope = randomUUID();
      const userId = `redis-lock-${scope}`;
      const emailHash = sha256(`lock-${scope}@example.com`);
      const tokenHash = sha256(`lock-tok-${scope}`);
      const ownerLock = `owner-lock-${scope}`;
      const wrongLock = `wrong-lock-${scope}`;
      trackTestScope(userId, emailHash, [tokenHash]);

      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash,
        ttlSeconds: 120,
      });

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash,
          lockToken: ownerLock,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "RESERVED", userId });

      // Attempting release with an incorrect lock token must keep COMMITTING + lock intact
      await passwordResetStore.releaseResetTokenReservation(
        tokenHash,
        wrongLock,
      );

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash,
          lockToken: `competitor-lock-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "IN_PROGRESS" });

      await expect(
        passwordResetStore.confirmResetTokenReservation(tokenHash, ownerLock),
      ).resolves.toBe(true);

      // Releasing with the matching lock token restores PENDING cleanly
      await passwordResetStore.releaseResetTokenReservation(
        tokenHash,
        ownerLock,
      );

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash,
          lockToken: `next-lock-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "RESERVED", userId });
    });

    it("returns EXPIRED and deletes the key when expires_at_ms <= nowMs before Redis TTL eviction", async () => {
      const scope = randomUUID();
      const userId = `redis-expms-${scope}`;
      const emailHash = sha256(`expms-${scope}@example.com`);
      const tokenHash = sha256(`expms-tok-${scope}`);
      const tokenKey = `auth:password_reset:token:${tokenHash}`;
      trackTestScope(userId, emailHash, [tokenHash]);

      await passwordResetStore.issueResetToken({
        userId,
        emailHash,
        tokenHash,
        ttlSeconds: 120,
      });

      const raw = await inspectorClient.get(tokenKey);
      expect(raw).not.toBeNull();
      const record = JSON.parse(raw as string) as Record<string, unknown>;
      record.expires_at_ms = Date.now() - 1_000;
      await inspectorClient.set(tokenKey, JSON.stringify(record), "KEEPTTL");

      await expect(
        passwordResetStore.reserveResetToken({
          tokenHash,
          lockToken: `lock-expms-${scope}`,
          lockTtlMs: 15_000,
        }),
      ).resolves.toEqual({ status: "EXPIRED" });

      // Lua script deleted the expired token key cleanly
      await expect(inspectorClient.get(tokenKey)).resolves.toBeNull();
    });
  },
);
