import { createHash, randomUUID } from "node:crypto";
import { RedisPasswordResetStore } from "../../src/infrastructure/messaging/redis-password-reset.store";
import {
  createIndependentStores,
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

describe("RedisPasswordResetStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let passwordResetStore: RedisPasswordResetStore;

  const trackTestScope = (
    userId: string,
    emailHash: string,
    hashes: string[],
  ) => {
    ctx.trackKeys(
      `auth:password_reset:user:${userId}`,
      `auth:password_reset:cooldown:${emailHash}`,
      `auth:password_reset:quota:${emailHash}`,
    );
    for (const tokenHash of hashes) {
      ctx.trackKeys(
        `auth:password_reset:token:${tokenHash}`,
        `auth:password_reset:lock:${tokenHash}`,
      );
    }
  };

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    passwordResetStore = new RedisPasswordResetStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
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

    // Wrong lockToken cannot confirm or consume the token
    await expect(
      passwordResetStore.confirmResetTokenReservation(tokenHashB, "wrong-lock"),
    ).resolves.toBe(false);
    await expect(
      passwordResetStore.consumeResetToken(tokenHashB, userId, "wrong-lock"),
    ).resolves.toBe(false);

    const pttlBeforeConsume = await ctx.inspectorClient.pttl(
      `auth:password_reset:token:${tokenHashB}`,
    );

    // Matching lockToken consumes cleanly, scrubs user_id/lock_token, preserves TTL, and deletes pointer/lock
    await expect(
      passwordResetStore.consumeResetToken(tokenHashB, userId, lockRetry),
    ).resolves.toBe(true);

    const pttlAfterConsume = await ctx.inspectorClient.pttl(
      `auth:password_reset:token:${tokenHashB}`,
    );
    expect(pttlAfterConsume).toBeGreaterThan(0);
    expect(pttlAfterConsume).toBeLessThanOrEqual(pttlBeforeConsume);

    const consumedRaw = await ctx.inspectorClient.get(
      `auth:password_reset:token:${tokenHashB}`,
    );
    expect(consumedRaw).not.toBeNull();
    const consumedRecord = JSON.parse(consumedRaw as string) as Record<
      string,
      unknown
    >;
    expect(consumedRecord.status).toBe("CONSUMED");
    expect(consumedRecord.user_id).toBe("");
    expect(consumedRecord.lock_token).toBeNull();
    expect(typeof consumedRecord.consumed_at).toBe("string");

    await expect(
      ctx.inspectorClient.get(`auth:password_reset:user:${userId}`),
    ).resolves.toBeNull();
    await expect(
      ctx.inspectorClient.get(`auth:password_reset:lock:${tokenHashB}`),
    ).resolves.toBeNull();

    // Duplicate consumption on already-CONSUMED token returns false
    await expect(
      passwordResetStore.consumeResetToken(tokenHashB, userId, lockRetry),
    ).resolves.toBe(false);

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
    await passwordResetStore.rollbackIssuedToken(tokenHash, userId, emailHash);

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
    await passwordResetStore.releaseResetTokenReservation(tokenHash, wrongLock);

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
    await passwordResetStore.releaseResetTokenReservation(tokenHash, ownerLock);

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

    const raw = await ctx.inspectorClient.get(tokenKey);
    expect(raw).not.toBeNull();
    const record = JSON.parse(raw as string) as Record<string, unknown>;
    record.expires_at_ms = Date.now() - 1_000;
    await ctx.inspectorClient.set(tokenKey, JSON.stringify(record), "KEEPTTL");

    await expect(
      passwordResetStore.reserveResetToken({
        tokenHash,
        lockToken: `lock-expms-${scope}`,
        lockTtlMs: 15_000,
      }),
    ).resolves.toEqual({ status: "EXPIRED" });

    // Lua script deleted the expired token key cleanly
    await expect(ctx.inspectorClient.get(tokenKey)).resolves.toBeNull();
  });

  it("enforces atomic cooldown and hourly quota concurrency over independent connections with PTTL and expiration resets", async () => {
    const scope = randomUUID();
    const cooldownUser = `redis-cd-exp-${scope}`;
    const cooldownEmailHash = sha256(`cd-exp-${scope}@example.com`);
    const quotaEmailHash = sha256(`quota-race-${scope}@example.com`);
    const expiryQuotaEmailHash = sha256(`quota-exp-${scope}@example.com`);
    trackTestScope(cooldownUser, cooldownEmailHash, []);
    trackTestScope(`redis-race-${scope}`, quotaEmailHash, []);
    trackTestScope(`redis-qexp-${scope}`, expiryQuotaEmailHash, []);

    // Cooldown TTL check and expiration
    await expect(
      passwordResetStore.checkAndRecordCooldown({
        emailHash: cooldownEmailHash,
        cooldownSeconds: 1,
        maxRequestsPerHour: 5,
        hourlyWindowSeconds: 60,
      }),
    ).resolves.toEqual({ status: "ALLOWED" });

    const cooldownPttl = await ctx.inspectorClient.pttl(
      `auth:password_reset:cooldown:${cooldownEmailHash}`,
    );
    const quotaPttl = await ctx.inspectorClient.pttl(
      `auth:password_reset:quota:${cooldownEmailHash}`,
    );
    expect(cooldownPttl).toBeGreaterThan(0);
    expect(cooldownPttl).toBeLessThanOrEqual(1_000);
    expect(quotaPttl).toBeGreaterThan(45_000);
    expect(quotaPttl).toBeLessThanOrEqual(60_000);

    const activeCooldown = await passwordResetStore.checkAndRecordCooldown({
      emailHash: cooldownEmailHash,
      cooldownSeconds: 1,
      maxRequestsPerHour: 5,
      hourlyWindowSeconds: 60,
    });
    expect(activeCooldown.status).toBe("COOLDOWN_ACTIVE");

    await new Promise((resolve) => setTimeout(resolve, 1150));

    await expect(
      passwordResetStore.checkAndRecordCooldown({
        emailHash: cooldownEmailHash,
        cooldownSeconds: 1,
        maxRequestsPerHour: 5,
        hourlyWindowSeconds: 60,
      }),
    ).resolves.toEqual({ status: "ALLOWED" });

    // Concurrent checkAndRecordCooldown across 6 independent Redis connections with maxRequestsPerHour = 3
    const workerPool = await createIndependentStores(
      6,
      (client) => new RedisPasswordResetStore(client),
    );

    try {
      const outcomes = await Promise.all(
        workerPool.stores.map((workerStore) =>
          workerStore.checkAndRecordCooldown({
            emailHash: quotaEmailHash,
            cooldownSeconds: 0,
            maxRequestsPerHour: 3,
            hourlyWindowSeconds: 60,
          }),
        ),
      );

      const allowedCount = outcomes.filter((o) => o.status === "ALLOWED").length;
      const exceededCount = outcomes.filter(
        (o) => o.status === "HOURLY_LIMIT_EXCEEDED",
      ).length;

      expect(allowedCount).toBe(3);
      expect(exceededCount).toBe(3);
      await expect(
        ctx.inspectorClient.get(`auth:password_reset:quota:${quotaEmailHash}`),
      ).resolves.toBe("3");
    } finally {
      await workerPool.close();
    }

    // Hourly quota expiration resets the counter
    await expect(
      passwordResetStore.checkAndRecordCooldown({
        emailHash: expiryQuotaEmailHash,
        cooldownSeconds: 0,
        maxRequestsPerHour: 1,
        hourlyWindowSeconds: 1,
      }),
    ).resolves.toEqual({ status: "ALLOWED" });

    const exceededBeforeExp = await passwordResetStore.checkAndRecordCooldown({
      emailHash: expiryQuotaEmailHash,
      cooldownSeconds: 0,
      maxRequestsPerHour: 1,
      hourlyWindowSeconds: 1,
    });
    expect(exceededBeforeExp.status).toBe("HOURLY_LIMIT_EXCEEDED");

    await new Promise((resolve) => setTimeout(resolve, 1150));

    await expect(
      passwordResetStore.checkAndRecordCooldown({
        emailHash: expiryQuotaEmailHash,
        cooldownSeconds: 0,
        maxRequestsPerHour: 1,
        hourlyWindowSeconds: 60,
      }),
    ).resolves.toEqual({ status: "ALLOWED" });
  });

  it("enforces single-winner reserveResetToken across independent connections and handles corrupted JSON, unreserved consume, and expired lock keys safely", async () => {
    const scope = randomUUID();
    const userId = `redis-ind-res-${scope}`;
    const emailHash = sha256(`ind-res-${scope}@example.com`);
    const tokenHash = sha256(`ind-res-tok-${scope}`);
    const corruptHash = sha256(`corrupt-tok-${scope}`);
    const unreservedHash = sha256(`unreserved-tok-${scope}`);
    const expLockUserId = `redis-exp-lock-${scope}`;
    const expLockHash = sha256(`exp-lock-tok-${scope}`);
    trackTestScope(userId, emailHash, [tokenHash, corruptHash, unreservedHash]);
    trackTestScope(expLockUserId, emailHash, [expLockHash]);

    // Corrupted token JSON self-heals via DEL -> MISSING
    await ctx.inspectorClient.set(
      `auth:password_reset:token:${corruptHash}`,
      "{bad-json",
      "EX",
      60,
    );
    await expect(
      passwordResetStore.reserveResetToken({
        tokenHash: corruptHash,
        lockToken: `lock-corrupt-${scope}`,
        lockTtlMs: 5_000,
      }),
    ).resolves.toEqual({ status: "MISSING" });
    await expect(
      ctx.inspectorClient.get(`auth:password_reset:token:${corruptHash}`),
    ).resolves.toBeNull();

    // Missing reservation lock (PENDING state) cannot confirm or consume
    await passwordResetStore.issueResetToken({
      userId,
      emailHash,
      tokenHash: unreservedHash,
      ttlSeconds: 120,
    });
    await expect(
      passwordResetStore.confirmResetTokenReservation(
        unreservedHash,
        `any-lock-${scope}`,
      ),
    ).resolves.toBe(false);
    await expect(
      passwordResetStore.consumeResetToken(
        unreservedHash,
        userId,
        `any-lock-${scope}`,
      ),
    ).resolves.toBe(false);

    // Independent-connection reserveResetToken race
    await passwordResetStore.issueResetToken({
      userId,
      emailHash,
      tokenHash,
      ttlSeconds: 120,
    });

    const workerPool = await createIndependentStores(
      5,
      (client) => new RedisPasswordResetStore(client),
    );

    try {
      const locks = workerPool.stores.map((_, idx) => `lock-w${idx}-${scope}`);
      const results = await Promise.all(
        workerPool.stores.map((workerStore, idx) =>
          workerStore.reserveResetToken({
            tokenHash,
            lockToken: locks[idx],
            lockTtlMs: 10_000,
          }),
        ),
      );

      const reservedIdx = results.findIndex((r) => r.status === "RESERVED");
      expect(reservedIdx).toBeGreaterThanOrEqual(0);
      expect(results.filter((r) => r.status === "RESERVED")).toHaveLength(1);
      expect(results.filter((r) => r.status === "IN_PROGRESS")).toHaveLength(4);
      await expect(
        ctx.inspectorClient.get(`auth:password_reset:lock:${tokenHash}`),
      ).resolves.toBe(locks[reservedIdx]);
    } finally {
      await workerPool.close();
    }

    // Expired lockKey while record remains COMMITTING with matching lock_token:
    // reserveResetToken sees status === COMMITTING -> IN_PROGRESS; wrong lock cannot consume; owning lock still owns COMMITTING record
    await passwordResetStore.issueResetToken({
      userId: expLockUserId,
      emailHash,
      tokenHash: expLockHash,
      ttlSeconds: 120,
    });
    const expOwnerLock = `exp-owner-${scope}`;
    await expect(
      passwordResetStore.reserveResetToken({
        tokenHash: expLockHash,
        lockToken: expOwnerLock,
        lockTtlMs: 100,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: expLockUserId });

    await new Promise((resolve) => setTimeout(resolve, 160));
    await expect(
      ctx.inspectorClient.get(`auth:password_reset:lock:${expLockHash}`),
    ).resolves.toBeNull();
    await expect(
      passwordResetStore.reserveResetToken({
        tokenHash: expLockHash,
        lockToken: `competing-${scope}`,
        lockTtlMs: 5_000,
      }),
    ).resolves.toEqual({ status: "IN_PROGRESS" });
    await expect(
      passwordResetStore.consumeResetToken(
        expLockHash,
        expLockUserId,
        `wrong-${scope}`,
      ),
    ).resolves.toBe(false);
    await expect(
      passwordResetStore.consumeResetToken(
        expLockHash,
        expLockUserId,
        expOwnerLock,
      ),
    ).resolves.toBe(true);
  });
});
