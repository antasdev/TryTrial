import { createHash, randomUUID } from "node:crypto";
import { RedisVerificationStore } from "../../src/infrastructure/messaging/redis-verification.store";
import {
  createIndependentStores,
  createRedisTestContext,
  waitForRedisKeyExpiry,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const otpKeyFor = (userId: string): string => `otp:email_verify:${userId}`;
const lockKeyFor = (userId: string): string =>
  `otp:email_verify:lock:${userId}`;
const resendKeyFor = (userId: string): string =>
  `otp:email_verify:resend:${userId}`;
const statusTokenKeyFor = (tokenHash: string): string =>
  `auth:verify_status:${tokenHash}`;

describe("RedisVerificationStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let store: RedisVerificationStore;

  const trackUserScope = (userId: string, tokenHashes: string[] = []): void => {
    ctx.trackKeys(
      otpKeyFor(userId),
      lockKeyFor(userId),
      resendKeyFor(userId),
      ...tokenHashes.map(statusTokenKeyFor),
    );
  };

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    store = new RedisVerificationStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe("Test Group A – Pending verification storage", () => {
    it("stores hashed OTP and status token with configured TTLs and expected fields", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-a1-${scope}`;
      const otpHash = sha256(`otp-${scope}`);
      const tokenHash = sha256(`token-${scope}`);
      trackUserScope(userId, [tokenHash]);

      const beforeMs = Date.now();
      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 45,
        maxAttempts: 5,
      });
      const afterMs = Date.now();

      const rawOtp = await ctx.inspectorClient.get(otpKeyFor(userId));
      const rawToken = await ctx.inspectorClient.get(
        statusTokenKeyFor(tokenHash),
      );
      expect(rawOtp).not.toBeNull();
      expect(rawToken).not.toBeNull();

      const otpRecord = JSON.parse(rawOtp as string) as Record<string, unknown>;
      expect(otpRecord).toMatchObject({
        otp_hash: otpHash,
        attempts: 0,
        max_attempts: 5,
        consumed: false,
      });
      expect(otpRecord.cooldown_until as number).toBeGreaterThanOrEqual(
        beforeMs + 45_000,
      );
      expect(otpRecord.cooldown_until as number).toBeLessThanOrEqual(
        afterMs + 45_000,
      );
      expect(otpRecord.expires_at as number).toBeGreaterThanOrEqual(
        beforeMs + 120_000,
      );
      expect(otpRecord.expires_at as number).toBeLessThanOrEqual(
        afterMs + 120_000,
      );

      const tokenRecord = JSON.parse(rawToken as string) as Record<
        string,
        unknown
      >;
      expect(tokenRecord.userId).toBe(userId);
      expect(typeof tokenRecord.createdAt).toBe("string");

      const otpPttl = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      const tokenPttl = await ctx.inspectorClient.pttl(
        statusTokenKeyFor(tokenHash),
      );
      expect(otpPttl).toBeGreaterThan(100_000);
      expect(otpPttl).toBeLessThanOrEqual(120_000);
      expect(tokenPttl).toBeGreaterThan(100_000);
      expect(tokenPttl).toBeLessThanOrEqual(120_000);

      const resolved = await store.getVerificationStatusToken(tokenHash);
      expect(resolved).toEqual({
        userId,
        resendCooldownUntilMs: otpRecord.cooldown_until,
      });
    });

    it("replaces existing pending verification data and resets attempts", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-a2-${scope}`;
      const otpHash1 = sha256(`otp-1-${scope}`);
      const otpHash2 = sha256(`otp-2-${scope}`);
      const tokenHash1 = sha256(`tok-1-${scope}`);
      const tokenHash2 = sha256(`tok-2-${scope}`);
      trackUserScope(userId, [tokenHash1, tokenHash2]);

      await store.storePendingVerification({
        userId,
        otpHash: otpHash1,
        verificationTokenHash: tokenHash1,
        otpTtlSeconds: 60,
        resendCooldownSeconds: 30,
        maxAttempts: 3,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: sha256(`wrong-${scope}`),
          lockToken: `lock-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISMATCH");

      await store.storePendingVerification({
        userId,
        otpHash: otpHash2,
        verificationTokenHash: tokenHash2,
        otpTtlSeconds: 180,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      const rawOtp = await ctx.inspectorClient.get(otpKeyFor(userId));
      expect(JSON.parse(rawOtp as string)).toMatchObject({
        otp_hash: otpHash2,
        attempts: 0,
        max_attempts: 5,
        consumed: false,
      });

      const replacedPttl = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      expect(replacedPttl).toBeGreaterThan(160_000);
      expect(replacedPttl).toBeLessThanOrEqual(180_000);
    });

    it("returns MISSING and null when pending verification data does not exist", async () => {
      const scope = randomUUID();
      const missingUserId = `redis-verify-a3-${scope}`;
      const missingTokenHash = sha256(`missing-${scope}`);

      await expect(
        store.verifyAndReserveOtp({
          userId: missingUserId,
          submittedOtpHash: sha256("000000"),
          lockToken: `lock-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISSING");
      await expect(
        store.getVerificationStatusToken(missingTokenHash),
      ).resolves.toBeNull();
    });
  });

  describe("Test Group B – Resend cooldown clearing and TTL preservation", () => {
    it("clears cooldown_until while preserving OTP PTTL and unrelated keys", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-b1-${scope}`;
      const otherUserId = `redis-verify-b1-other-${scope}`;
      const otpHash = sha256(`otp-${scope}`);
      const tokenHash = sha256(`tok-${scope}`);
      const otherTokenHash = sha256(`tok-other-${scope}`);
      trackUserScope(userId, [tokenHash]);
      trackUserScope(otherUserId, [otherTokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await store.storePendingVerification({
        userId: otherUserId,
        otpHash: sha256(`otp-other-${scope}`),
        verificationTokenHash: otherTokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      const otpBefore = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;

      await new Promise((resolve) => setTimeout(resolve, 150));
      const pttlBefore = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      const otherBefore = await ctx.inspectorClient.get(otpKeyFor(otherUserId));

      await store.clearResendCooldown(userId);

      const pttlAfter = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      expect(pttlAfter).toBeGreaterThan(0);
      expect(pttlAfter).toBeLessThanOrEqual(pttlBefore);
      expect(pttlBefore - pttlAfter).toBeLessThan(2_000);

      const updatedOtp = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(updatedOtp).toMatchObject({
        otp_hash: otpHash,
        attempts: otpBefore.attempts,
        max_attempts: otpBefore.max_attempts,
        expires_at: otpBefore.expires_at,
        consumed: false,
        cooldown_until: 0,
      });

      await expect(
        ctx.inspectorClient.get(otpKeyFor(otherUserId)),
      ).resolves.toBe(otherBefore);
      await expect(
        ctx.inspectorClient.get(statusTokenKeyFor(tokenHash)),
      ).resolves.not.toBeNull();
    });

    it("no-ops safely when pending OTP key is missing or already expired", async () => {
      const scope = randomUUID();
      const missingUserId = `redis-verify-b2-missing-${scope}`;
      const expiredUserId = `redis-verify-b2-expired-${scope}`;
      const expiredTokenHash = sha256(`tok-exp-${scope}`);
      trackUserScope(missingUserId);
      trackUserScope(expiredUserId, [expiredTokenHash]);

      await expect(
        store.clearResendCooldown(missingUserId),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(missingUserId)),
      ).resolves.toBeNull();

      await store.storePendingVerification({
        userId: expiredUserId,
        otpHash: sha256(`otp-exp-${scope}`),
        verificationTokenHash: expiredTokenHash,
        otpTtlSeconds: 1,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await waitForRedisKeyExpiry(ctx.inspectorClient, otpKeyFor(expiredUserId));

      await expect(
        store.clearResendCooldown(expiredUserId),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(expiredUserId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.pttl(otpKeyFor(expiredUserId)),
      ).resolves.toBe(-2);
    });

    it("is atomic against concurrent OTP updates and never creates a permanent key when racing with key deletion", async () => {
      const scope = randomUUID();
      const concurrentUserId = `redis-verify-b3-atom-${scope}`;
      const raceDeleteUserId = `redis-verify-b3-del-${scope}`;
      const tokenHash1 = sha256(`tok-b3-1-${scope}`);
      const tokenHash2 = sha256(`tok-b3-2-${scope}`);
      trackUserScope(concurrentUserId, [tokenHash1]);
      trackUserScope(raceDeleteUserId, [tokenHash2]);

      await store.storePendingVerification({
        userId: concurrentUserId,
        otpHash: sha256(`valid-b3-${scope}`),
        verificationTokenHash: tokenHash1,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await store.storePendingVerification({
        userId: raceDeleteUserId,
        otpHash: sha256(`valid-b3-del-${scope}`),
        verificationTokenHash: tokenHash2,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      const workerPool = await createIndependentStores(
        2,
        (client) => new RedisVerificationStore(client),
      );

      try {
        const [store1, store2] = workerPool.stores;

        // Concurrent clearResendCooldown + wrong verifyAndReserveOtp must preserve both updates
        await Promise.all([
          store1.clearResendCooldown(concurrentUserId),
          store2.verifyAndReserveOtp({
            userId: concurrentUserId,
            submittedOtpHash: sha256(`wrong-b3-${scope}`),
            lockToken: `lock-b3-${scope}`,
            lockTtlMs: 5_000,
          }),
        ]);

        const recordAfterRace = JSON.parse(
          (await ctx.inspectorClient.get(
            otpKeyFor(concurrentUserId),
          )) as string,
        ) as Record<string, unknown>;
        expect(recordAfterRace.cooldown_until).toBe(0);
        expect(recordAfterRace.attempts).toBe(1);
        const pttlConcurrent = await ctx.inspectorClient.pttl(
          otpKeyFor(concurrentUserId),
        );
        expect(pttlConcurrent).toBeGreaterThan(0);

        // Concurrent clearPendingVerification + clearResendCooldown must never leave a permanent (TTL=-1) key
        await Promise.all([
          store1.clearPendingVerification(raceDeleteUserId),
          store2.clearResendCooldown(raceDeleteUserId),
        ]);
        const racePttl = await ctx.inspectorClient.pttl(
          otpKeyFor(raceDeleteUserId),
        );
        expect(racePttl).toBe(-2);
      } finally {
        await workerPool.close();
      }
    });
  });

  describe("Test Group C – OTP attempt limits", () => {
    it("increments attempts, enforces exact maxAttempts boundary, preserves TTL, and expires with record", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-c1-${scope}`;
      const validOtpHash = sha256(`valid-${scope}`);
      const wrongOtpHash = sha256(`wrong-${scope}`);
      const tokenHash = sha256(`tok-${scope}`);
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash: validOtpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 3,
      });

      const initialPttl = await ctx.inspectorClient.pttl(otpKeyFor(userId));

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: wrongOtpHash,
          lockToken: `lock-1-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISMATCH");

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: wrongOtpHash,
          lockToken: `lock-2-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISMATCH");

      const midRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(midRecord.attempts).toBe(2);
      expect(midRecord.otp_hash).toBe(validOtpHash);

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: wrongOtpHash,
          lockToken: `lock-3-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("ATTEMPT_LIMIT_REACHED");

      const maxedRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(maxedRecord.attempts).toBe(3);
      expect(maxedRecord.otp_hash).toBe("");

      const pttlAfterMax = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      expect(pttlAfterMax).toBeGreaterThan(0);
      expect(pttlAfterMax).toBeLessThanOrEqual(initialPttl);

      // Even the originally valid OTP is rejected once max attempts are reached
      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: validOtpHash,
          lockToken: `lock-4-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("LIMIT_EXCEEDED");

      const afterLimitRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(afterLimitRecord.attempts).toBe(3);
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();
    });

    it("expires the attempt counter when OTP TTL elapses", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-c2-${scope}`;
      const tokenHash = sha256(`tok-c2-${scope}`);
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash: sha256(`valid-c2-${scope}`),
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 1,
        resendCooldownSeconds: 60,
        maxAttempts: 2,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: sha256(`wrong-c2-${scope}`),
          lockToken: `lock-c2-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISMATCH");

      await new Promise((resolve) => setTimeout(resolve, 1150));

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: sha256(`wrong-c2-${scope}`),
          lockToken: `lock-c2-after-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISSING");
    });
  });

  describe("Test Group D – OTP reservation, locking, and concurrency", () => {
    it("creates reservation lock with PX TTL, rejects concurrent IN_PROGRESS, and allows retry after lock expiry", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-d1-${scope}`;
      const otpHash = sha256(`otp-d1-${scope}`);
      const tokenHash = sha256(`tok-d1-${scope}`);
      const lock1 = `lock-1-${scope}`;
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: lock1,
          lockTtlMs: 250,
        }),
      ).resolves.toBe("RESERVED");

      await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
        lock1,
      );
      const lockPttl = await ctx.inspectorClient.pttl(lockKeyFor(userId));
      expect(lockPttl).toBeGreaterThan(0);
      expect(lockPttl).toBeLessThanOrEqual(250);

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: `lock-2-${scope}`,
          lockTtlMs: 250,
        }),
      ).resolves.toBe("IN_PROGRESS");

      await new Promise((resolve) => setTimeout(resolve, 320));

      const lock3 = `lock-3-${scope}`;
      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: lock3,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("RESERVED");
      await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
        lock3,
      );
    });

    it("returns EXPIRED when expires_at <= nowMs even before Redis TTL eviction", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-d2-${scope}`;
      const otpHash = sha256(`otp-d2-${scope}`);
      const tokenHash = sha256(`tok-d2-${scope}`);
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      const raw = await ctx.inspectorClient.get(otpKeyFor(userId));
      const record = JSON.parse(raw as string) as Record<string, unknown>;
      record.expires_at = Date.now() - 1_000;
      await ctx.inspectorClient.set(
        otpKeyFor(userId),
        JSON.stringify(record),
        "KEEPTTL",
      );

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: `lock-d2-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("EXPIRED");
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();
    });

    it("guarantees strictly one winner across concurrent verifyAndReserveOtp calls over separate Redis connections", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-d3-${scope}`;
      const otpHash = sha256(`otp-d3-${scope}`);
      const tokenHash = sha256(`tok-d3-${scope}`);
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      const workerPool = await createIndependentStores(
        5,
        (client) => new RedisVerificationStore(client),
      );

      try {
        const lockTokens = workerPool.stores.map(
          (_, idx) => `lock-w${idx}-${scope}`,
        );
        const statuses = await Promise.all(
          workerPool.stores.map((workerStore, idx) =>
            workerStore.verifyAndReserveOtp({
              userId,
              submittedOtpHash: otpHash,
              lockToken: lockTokens[idx],
              lockTtlMs: 10_000,
            }),
          ),
        );

        const reservedIndices = statuses
          .map((status, idx) => (status === "RESERVED" ? idx : -1))
          .filter((idx) => idx >= 0);
        const inProgressCount = statuses.filter(
          (status) => status === "IN_PROGRESS",
        ).length;

        expect(reservedIndices).toHaveLength(1);
        expect(inProgressCount).toBe(4);
        await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
          lockTokens[reservedIndices[0]],
        );
      } finally {
        await workerPool.close();
      }
    });
  });

  describe("Test Group E – Lock consumption", () => {
    it("consumes reserved OTP with matching lock, preserves TTL, clears lock, stays idempotent, and leaves other users untouched", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-e1-${scope}`;
      const otherUserId = `redis-verify-e1-other-${scope}`;
      const otpHash = sha256(`otp-e1-${scope}`);
      const otherOtpHash = sha256(`otp-e1-other-${scope}`);
      const tokenHash = sha256(`tok-e1-${scope}`);
      const otherTokenHash = sha256(`tok-e1-other-${scope}`);
      const lockToken = `lock-e1-${scope}`;
      trackUserScope(userId, [tokenHash]);
      trackUserScope(otherUserId, [otherTokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await store.storePendingVerification({
        userId: otherUserId,
        otpHash: otherOtpHash,
        verificationTokenHash: otherTokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");

      const pttlBefore = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      await store.consumeVerifiedOtp(userId, lockToken);
      const pttlAfter = await ctx.inspectorClient.pttl(otpKeyFor(userId));

      expect(pttlAfter).toBeGreaterThan(0);
      expect(pttlAfter).toBeLessThanOrEqual(pttlBefore);

      const consumedRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(consumedRecord.consumed).toBe(true);
      expect(consumedRecord.otp_hash).toBe("");
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: `lock-e1-retry-${scope}`,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("CONSUMED");

      // Duplicate consumption remains safe
      await expect(
        store.consumeVerifiedOtp(userId, lockToken),
      ).resolves.toBeUndefined();

      // Unrelated user record stays intact
      const otherRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(otherUserId))) as string,
      ) as Record<string, unknown>;
      expect(otherRecord.consumed).toBe(false);
      expect(otherRecord.otp_hash).toBe(otherOtpHash);
    });

    it("does not allow an incorrect lock to consume another request's active reservation", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-e2-${scope}`;
      const otpHash = sha256(`otp-e2-${scope}`);
      const tokenHash = sha256(`tok-e2-${scope}`);
      const ownerLock = `owner-lock-${scope}`;
      const wrongLock = `wrong-lock-${scope}`;
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: ownerLock,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");

      const pttlBeforeWrongConsume = await ctx.inspectorClient.pttl(
        otpKeyFor(userId),
      );
      await store.consumeVerifiedOtp(userId, wrongLock);
      const pttlAfterWrongConsume = await ctx.inspectorClient.pttl(
        otpKeyFor(userId),
      );

      expect(pttlAfterWrongConsume).toBeGreaterThan(0);
      expect(pttlAfterWrongConsume).toBeLessThanOrEqual(
        pttlBeforeWrongConsume,
      );
      expect(pttlBeforeWrongConsume - pttlAfterWrongConsume).toBeLessThan(
        2_000,
      );

      await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
        ownerLock,
      );
      const recordAfterWrongConsume = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(recordAfterWrongConsume.consumed).toBe(false);
      expect(recordAfterWrongConsume.otp_hash).toBe(otpHash);

      // Owning lock can still consume cleanly afterward
      await store.consumeVerifiedOtp(userId, ownerLock);
      const recordAfterOwnerConsume = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(recordAfterOwnerConsume.consumed).toBe(true);
      expect(recordAfterOwnerConsume.otp_hash).toBe("");
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();
    });

    it("does not consume when the reservation lock does not exist or has already expired", async () => {
      const scope = randomUUID();
      const noLockUserId = `redis-verify-e3-none-${scope}`;
      const expiredLockUserId = `redis-verify-e3-exp-${scope}`;
      const otpHash1 = sha256(`otp-e3-1-${scope}`);
      const otpHash2 = sha256(`otp-e3-2-${scope}`);
      const tokenHash1 = sha256(`tok-e3-1-${scope}`);
      const tokenHash2 = sha256(`tok-e3-2-${scope}`);
      const lock2 = `lock-e3-${scope}`;
      trackUserScope(noLockUserId, [tokenHash1]);
      trackUserScope(expiredLockUserId, [tokenHash2]);

      await store.storePendingVerification({
        userId: noLockUserId,
        otpHash: otpHash1,
        verificationTokenHash: tokenHash1,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await store.consumeVerifiedOtp(noLockUserId, `absent-lock-${scope}`);
      const recordNoLock = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(noLockUserId))) as string,
      ) as Record<string, unknown>;
      expect(recordNoLock.consumed).toBe(false);
      expect(recordNoLock.otp_hash).toBe(otpHash1);

      await store.storePendingVerification({
        userId: expiredLockUserId,
        otpHash: otpHash2,
        verificationTokenHash: tokenHash2,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await expect(
        store.verifyAndReserveOtp({
          userId: expiredLockUserId,
          submittedOtpHash: otpHash2,
          lockToken: lock2,
          lockTtlMs: 120,
        }),
      ).resolves.toBe("RESERVED");

      await new Promise((resolve) => setTimeout(resolve, 180));
      await store.consumeVerifiedOtp(expiredLockUserId, lock2);

      const recordExpiredLock = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(expiredLockUserId))) as string,
      ) as Record<string, unknown>;
      expect(recordExpiredLock.consumed).toBe(false);
      expect(recordExpiredLock.otp_hash).toBe(otpHash2);
    });
  });

  describe("Test Group F – Lock release", () => {
    it("releases lock only for the matching owner and allows subsequent reservation", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-f1-${scope}`;
      const otpHash = sha256(`otp-f1-${scope}`);
      const tokenHash = sha256(`tok-f1-${scope}`);
      const ownerLock = `owner-lock-${scope}`;
      const wrongLock = `wrong-lock-${scope}`;
      trackUserScope(userId, [tokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: ownerLock,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");

      // Wrong lock cannot release active reservation
      await store.releaseOtpReservation(userId, wrongLock);
      await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
        ownerLock,
      );
      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: `competing-${scope}`,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("IN_PROGRESS");

      // Matching owner releases cleanly, allowing re-reservation
      await store.releaseOtpReservation(userId, ownerLock);
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();

      const nextLock = `next-lock-${scope}`;
      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: nextLock,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");
      await expect(ctx.inspectorClient.get(lockKeyFor(userId))).resolves.toBe(
        nextLock,
      );
    });

    it("no-ops safely when releasing a missing or expired lock", async () => {
      const scope = randomUUID();
      const missingUserId = `redis-verify-f2-missing-${scope}`;
      const expiredUserId = `redis-verify-f2-exp-${scope}`;
      const otpHash = sha256(`otp-f2-${scope}`);
      const tokenHash = sha256(`tok-f2-${scope}`);
      const expiredLock = `expired-lock-${scope}`;
      trackUserScope(missingUserId);
      trackUserScope(expiredUserId, [tokenHash]);

      await expect(
        store.releaseOtpReservation(missingUserId, `any-${scope}`),
      ).resolves.toBeUndefined();

      await store.storePendingVerification({
        userId: expiredUserId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await expect(
        store.verifyAndReserveOtp({
          userId: expiredUserId,
          submittedOtpHash: otpHash,
          lockToken: expiredLock,
          lockTtlMs: 100,
        }),
      ).resolves.toBe("RESERVED");

      await new Promise((resolve) => setTimeout(resolve, 160));
      await expect(
        store.releaseOtpReservation(expiredUserId, expiredLock),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(lockKeyFor(expiredUserId)),
      ).resolves.toBeNull();
    });
  });

  describe("Test Group G – Resend cooldown", () => {
    it("enforces resend cooldown without extending OTP TTL on blocked calls and succeeds after expiry or when missing", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-g1-${scope}`;
      trackUserScope(userId);

      // Missing initial OTP key allows immediate resend issuance
      await expect(
        store.issueResendOtp({
          userId,
          otpHash: sha256(`otp-g1-1-${scope}`),
          issuanceId: `iss-1-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 1,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });

      const pttlAfterFirst = await ctx.inspectorClient.pttl(otpKeyFor(userId));
      expect(pttlAfterFirst).toBeGreaterThan(100_000);
      expect(pttlAfterFirst).toBeLessThanOrEqual(120_000);

      await new Promise((resolve) => setTimeout(resolve, 150));

      const blockedOutcome = await store.issueResendOtp({
        userId,
        otpHash: sha256(`otp-g1-2-${scope}`),
        issuanceId: `iss-2-${scope}`,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 1,
        maxAttempts: 5,
        maxResendsPerHour: 5,
        hourlyWindowSeconds: 60,
      });
      expect(blockedOutcome).toEqual({
        status: "COOLDOWN_ACTIVE",
        retryAfterSeconds: 1,
      });

      const pttlDuringCooldown = await ctx.inspectorClient.pttl(
        otpKeyFor(userId),
      );
      expect(pttlDuringCooldown).toBeLessThanOrEqual(pttlAfterFirst);
      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "1",
      );

      // Wait until 1s cooldown elapses
      await new Promise((resolve) => setTimeout(resolve, 1050));

      await expect(
        store.issueResendOtp({
          userId,
          otpHash: sha256(`otp-g1-3-${scope}`),
          issuanceId: `iss-3-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 1,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });
      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "2",
      );
    });

    it("returns IN_PROGRESS while locked and CONSUMED after OTP consumption without incrementing quota", async () => {
      const scope = randomUUID();
      const lockedUserId = `redis-verify-g2-lock-${scope}`;
      const consumedUserId = `redis-verify-g2-cons-${scope}`;
      const lockedOtpHash = sha256(`otp-g2-lock-${scope}`);
      const consumedOtpHash = sha256(`otp-g2-cons-${scope}`);
      const lockedTokenHash = sha256(`tok-g2-lock-${scope}`);
      const consumedTokenHash = sha256(`tok-g2-cons-${scope}`);
      const consLock = `lock-g2-cons-${scope}`;
      trackUserScope(lockedUserId, [lockedTokenHash]);
      trackUserScope(consumedUserId, [consumedTokenHash]);

      await store.storePendingVerification({
        userId: lockedUserId,
        otpHash: lockedOtpHash,
        verificationTokenHash: lockedTokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 0,
        maxAttempts: 5,
      });
      await expect(
        store.verifyAndReserveOtp({
          userId: lockedUserId,
          submittedOtpHash: lockedOtpHash,
          lockToken: `lock-g2-active-${scope}`,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");

      await expect(
        store.issueResendOtp({
          userId: lockedUserId,
          otpHash: sha256(`otp-g2-new-${scope}`),
          issuanceId: `iss-g2-lock-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 60,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "IN_PROGRESS" });
      await expect(
        ctx.inspectorClient.get(resendKeyFor(lockedUserId)),
      ).resolves.toBeNull();

      await store.storePendingVerification({
        userId: consumedUserId,
        otpHash: consumedOtpHash,
        verificationTokenHash: consumedTokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 0,
        maxAttempts: 5,
      });
      await expect(
        store.verifyAndReserveOtp({
          userId: consumedUserId,
          submittedOtpHash: consumedOtpHash,
          lockToken: consLock,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");
      await store.consumeVerifiedOtp(consumedUserId, consLock);

      await expect(
        store.issueResendOtp({
          userId: consumedUserId,
          otpHash: sha256(`otp-g2-after-cons-${scope}`),
          issuanceId: `iss-g2-cons-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 60,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "CONSUMED" });
      await expect(
        ctx.inspectorClient.get(resendKeyFor(consumedUserId)),
      ).resolves.toBeNull();
    });
  });

  describe("Test Group H – Hourly resend quota, rollback, and concurrency", () => {
    it("enforces exact hourly limit, sets TTL, rolls back on SMTP failure, and resets after quota expiration", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-h1-${scope}`;
      const missingRollbackUser = `redis-verify-h1-missing-${scope}`;
      const otpHash1 = sha256(`otp-h1-1-${scope}`);
      const otpHash2 = sha256(`otp-h1-2-${scope}`);
      const otpHash3 = sha256(`otp-h1-3-${scope}`);
      trackUserScope(userId);
      trackUserScope(missingRollbackUser);

      await expect(
        store.issueResendOtp({
          userId,
          otpHash: otpHash1,
          issuanceId: `iss-1-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 0,
          maxAttempts: 5,
          maxResendsPerHour: 2,
          hourlyWindowSeconds: 2,
        }),
      ).resolves.toEqual({ status: "ISSUED" });

      const quotaPttl = await ctx.inspectorClient.pttl(resendKeyFor(userId));
      expect(quotaPttl).toBeGreaterThan(0);
      expect(quotaPttl).toBeLessThanOrEqual(2_000);

      await expect(
        store.issueResendOtp({
          userId,
          otpHash: otpHash2,
          issuanceId: `iss-2-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 0,
          maxAttempts: 5,
          maxResendsPerHour: 2,
          hourlyWindowSeconds: 2,
        }),
      ).resolves.toEqual({ status: "ISSUED" });

      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "2",
      );

      const exceeded = await store.issueResendOtp({
        userId,
        otpHash: otpHash3,
        issuanceId: `iss-3-${scope}`,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 0,
        maxAttempts: 5,
        maxResendsPerHour: 2,
        hourlyWindowSeconds: 2,
      });
      expect(exceeded.status).toBe("HOURLY_LIMIT_EXCEEDED");
      if (exceeded.status === "HOURLY_LIMIT_EXCEEDED") {
        expect(exceeded.retryAfterSeconds).toBeGreaterThan(0);
        expect(exceeded.retryAfterSeconds).toBeLessThanOrEqual(2);
      }
      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "2",
      );

      // Mismatched rollback is rejected
      await expect(
        store.rollbackResendOtp(userId, otpHash1, `wrong-iss-${scope}`),
      ).resolves.toBe("MISMATCHED_ISSUANCE");

      // Matching rollback clears cooldown_until to 0, preserves OTP PTTL via KEEPTTL, and decrements quota counter
      const otpPttlBeforeRollback = await ctx.inspectorClient.pttl(
        otpKeyFor(userId),
      );
      await expect(
        store.rollbackResendOtp(userId, otpHash2, `iss-2-${scope}`),
      ).resolves.toBe("ROLLED_BACK");
      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "1",
      );
      const otpAfterRollback = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(userId))) as string,
      ) as Record<string, unknown>;
      expect(otpAfterRollback.cooldown_until).toBe(0);
      const otpPttlAfterRollback = await ctx.inspectorClient.pttl(
        otpKeyFor(userId),
      );
      expect(otpPttlAfterRollback).toBeGreaterThan(0);
      expect(otpPttlAfterRollback).toBeLessThanOrEqual(otpPttlBeforeRollback);

      // Missing record rollback returns NO_RECORD
      await expect(
        store.rollbackResendOtp(
          missingRollbackUser,
          otpHash1,
          `iss-none-${scope}`,
        ),
      ).resolves.toBe("NO_RECORD");

      // Wait for 2s hourly window expiry -> quota resets
      await new Promise((resolve) => setTimeout(resolve, 2150));

      await expect(
        store.issueResendOtp({
          userId,
          otpHash: otpHash3,
          issuanceId: `iss-after-exp-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 0,
          maxAttempts: 5,
          maxResendsPerHour: 2,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });
      await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
        "1",
      );
    });

    it("deletes resend quota key when count <= 1 on rollback and rejects ALREADY_CONSUMED records", async () => {
      const scope = randomUUID();
      const singleQuotaUserId = `redis-verify-h3-del-${scope}`;
      const consumedUserId = `redis-verify-h3-cons-${scope}`;
      const otpHash1 = sha256(`otp-h3-1-${scope}`);
      const issId1 = `iss-h3-1-${scope}`;
      const otpHash2 = sha256(`otp-h3-2-${scope}`);
      const issId2 = `iss-h3-2-${scope}`;
      trackUserScope(singleQuotaUserId);
      trackUserScope(consumedUserId);

      // Single resend -> count == 1 -> rollback deletes resend key cleanly and resets cooldown_until=0 with KEEPTTL
      await expect(
        store.issueResendOtp({
          userId: singleQuotaUserId,
          otpHash: otpHash1,
          issuanceId: issId1,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 45,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });
      await expect(
        ctx.inspectorClient.get(resendKeyFor(singleQuotaUserId)),
      ).resolves.toBe("1");

      const pttlBefore = await ctx.inspectorClient.pttl(
        otpKeyFor(singleQuotaUserId),
      );
      await expect(
        store.rollbackResendOtp(singleQuotaUserId, otpHash1, issId1),
      ).resolves.toBe("ROLLED_BACK");

      await expect(
        ctx.inspectorClient.get(resendKeyFor(singleQuotaUserId)),
      ).resolves.toBeNull();
      const rolledBackRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(singleQuotaUserId))) as string,
      ) as Record<string, unknown>;
      expect(rolledBackRecord.cooldown_until).toBe(0);
      const pttlAfter = await ctx.inspectorClient.pttl(
        otpKeyFor(singleQuotaUserId),
      );
      expect(pttlAfter).toBeGreaterThan(0);
      expect(pttlAfter).toBeLessThanOrEqual(pttlBefore);

      // Consumed record matching issuance_id & otp_hash returns ALREADY_CONSUMED without altering quota
      await expect(
        store.issueResendOtp({
          userId: consumedUserId,
          otpHash: otpHash2,
          issuanceId: issId2,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 45,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });

      const rawConsumed = await ctx.inspectorClient.get(
        otpKeyFor(consumedUserId),
      );
      const consumedRecord = JSON.parse(rawConsumed as string) as Record<
        string,
        unknown
      >;
      consumedRecord.consumed = true;
      await ctx.inspectorClient.set(
        otpKeyFor(consumedUserId),
        JSON.stringify(consumedRecord),
        "KEEPTTL",
      );

      await expect(
        store.rollbackResendOtp(consumedUserId, otpHash2, issId2),
      ).resolves.toBe("ALREADY_CONSUMED");
      await expect(
        ctx.inspectorClient.get(resendKeyFor(consumedUserId)),
      ).resolves.toBe("1");
    });

    it("enforces atomic hourly resend quota across concurrent requests over separate connections", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-h2-${scope}`;
      trackUserScope(userId);

      // Issue 2 of 3 allowed hourly resends so only 1 slot remains before racing
      for (let i = 0; i < 2; i += 1) {
        await expect(
          store.issueResendOtp({
            userId,
            otpHash: sha256(`otp-h2-seed-${i}-${scope}`),
            issuanceId: `iss-h2-seed-${i}-${scope}`,
            otpTtlSeconds: 120,
            resendCooldownSeconds: 0,
            maxAttempts: 5,
            maxResendsPerHour: 3,
            hourlyWindowSeconds: 60,
          }),
        ).resolves.toEqual({ status: "ISSUED" });
        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      const workerPool = await createIndependentStores(
        5,
        (client) => new RedisVerificationStore(client),
      );

      try {
        const boundaryOutcomes = await Promise.all(
          workerPool.stores.map((workerStore, idx) =>
            workerStore.issueResendOtp({
              userId,
              otpHash: sha256(`otp-h2-${idx}-${scope}`),
              issuanceId: `iss-h2-${idx}-${scope}`,
              otpTtlSeconds: 120,
              resendCooldownSeconds: 0,
              maxAttempts: 5,
              maxResendsPerHour: 3,
              hourlyWindowSeconds: 60,
            }),
          ),
        );

        const issuedCount = boundaryOutcomes.filter(
          (o) => o.status === "ISSUED",
        ).length;
        const rejectedCount = boundaryOutcomes.filter(
          (o) =>
            o.status === "HOURLY_LIMIT_EXCEEDED" ||
            o.status === "COOLDOWN_ACTIVE",
        ).length;

        expect(issuedCount).toBe(1);
        expect(rejectedCount).toBe(4);
        await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
          "3",
        );

        // Wait past any sub-millisecond cooldown_until timestamp and race again at max quota
        await new Promise((resolve) => setTimeout(resolve, 25));
        const exhaustedOutcomes = await Promise.all(
          workerPool.stores.map((workerStore, idx) =>
            workerStore.issueResendOtp({
              userId,
              otpHash: sha256(`otp-h2-over-${idx}-${scope}`),
              issuanceId: `iss-h2-over-${idx}-${scope}`,
              otpTtlSeconds: 120,
              resendCooldownSeconds: 0,
              maxAttempts: 5,
              maxResendsPerHour: 3,
              hourlyWindowSeconds: 60,
            }),
          ),
        );

        expect(
          exhaustedOutcomes.every((o) => o.status === "HOURLY_LIMIT_EXCEEDED"),
        ).toBe(true);
        await expect(ctx.inspectorClient.get(resendKeyFor(userId))).resolves.toBe(
          "3",
        );
      } finally {
        await workerPool.close();
      }
    });
  });

  describe("Test Group I – Verification status token", () => {
    it("reads token non-destructively without extending TTL, handles corrupted/expired tokens, and guarantees single-use under concurrency", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-i1-${scope}`;
      const tokenHash = sha256(`tok-i1-${scope}`);
      const shortTokenHash = sha256(`tok-i1-short-${scope}`);
      const corruptTokenHash = sha256(`tok-i1-corrupt-${scope}`);
      trackUserScope(userId, [tokenHash, shortTokenHash, corruptTokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash: sha256(`otp-i1-${scope}`),
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await new Promise((resolve) => setTimeout(resolve, 120));
      const pttlBeforeRead = await ctx.inspectorClient.pttl(
        statusTokenKeyFor(tokenHash),
      );

      const resolution = await store.getVerificationStatusToken(tokenHash);
      expect(resolution?.userId).toBe(userId);
      expect(typeof resolution?.resendCooldownUntilMs).toBe("number");

      const pttlAfterRead = await ctx.inspectorClient.pttl(
        statusTokenKeyFor(tokenHash),
      );
      expect(pttlAfterRead).toBeGreaterThan(0);
      expect(pttlAfterRead).toBeLessThanOrEqual(pttlBeforeRead);

      // Concurrent single-use consumption over independent connections
      const workerPool = await createIndependentStores(
        5,
        (client) => new RedisVerificationStore(client),
      );
      try {
        const consumeResults = await Promise.all(
          workerPool.stores.map((workerStore) =>
            workerStore.consumeVerificationStatusToken(tokenHash),
          ),
        );
        expect(consumeResults.filter(Boolean)).toHaveLength(1);
        expect(consumeResults.filter((res) => !res)).toHaveLength(4);
      } finally {
        await workerPool.close();
      }

      await expect(
        store.consumeVerificationStatusToken(tokenHash),
      ).resolves.toBe(false);
      await expect(
        store.getVerificationStatusToken(tokenHash),
      ).resolves.toBeNull();

      // Unknown token rejected
      await expect(
        store.consumeVerificationStatusToken(sha256(`unknown-${scope}`)),
      ).resolves.toBe(false);

      // Corrupted token JSON rejected safely
      await ctx.inspectorClient.set(
        statusTokenKeyFor(corruptTokenHash),
        "{not-json",
        "EX",
        60,
      );
      await expect(
        store.getVerificationStatusToken(corruptTokenHash),
      ).resolves.toBeNull();

      // Short-TTL token expires cleanly
      await store.storePendingVerification({
        userId,
        otpHash: sha256(`otp-i1-short-${scope}`),
        verificationTokenHash: shortTokenHash,
        otpTtlSeconds: 1,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });
      await new Promise((resolve) => setTimeout(resolve, 1150));
      await expect(
        store.getVerificationStatusToken(shortTokenHash),
      ).resolves.toBeNull();
      await expect(
        store.consumeVerificationStatusToken(shortTokenHash),
      ).resolves.toBe(false);
    });

    it("resolves userId with null cooldown when OTP key is missing or contains corrupted JSON", async () => {
      const scope = randomUUID();
      const missingOtpUserId = `redis-verify-i2-miss-${scope}`;
      const corruptOtpUserId = `redis-verify-i2-bad-${scope}`;
      const tokenHashMissingOtp = sha256(`tok-i2-miss-${scope}`);
      const tokenHashCorruptOtp = sha256(`tok-i2-bad-${scope}`);
      trackUserScope(missingOtpUserId, [tokenHashMissingOtp]);
      trackUserScope(corruptOtpUserId, [tokenHashCorruptOtp]);

      await ctx.inspectorClient.set(
        statusTokenKeyFor(tokenHashMissingOtp),
        JSON.stringify({
          userId: missingOtpUserId,
          createdAt: new Date().toISOString(),
        }),
        "EX",
        60,
      );
      await expect(
        store.getVerificationStatusToken(tokenHashMissingOtp),
      ).resolves.toEqual({
        userId: missingOtpUserId,
        resendCooldownUntilMs: null,
      });

      await ctx.inspectorClient.set(
        statusTokenKeyFor(tokenHashCorruptOtp),
        JSON.stringify({
          userId: corruptOtpUserId,
          createdAt: new Date().toISOString(),
        }),
        "EX",
        60,
      );
      await ctx.inspectorClient.set(
        otpKeyFor(corruptOtpUserId),
        "{corrupted-otp-json",
        "EX",
        60,
      );
      await expect(
        store.getVerificationStatusToken(tokenHashCorruptOtp),
      ).resolves.toEqual({
        userId: corruptOtpUserId,
        resendCooldownUntilMs: null,
      });
    });
  });

  describe("Test Group J – Clear pending verification", () => {
    it("deletes user verification, lock, and resend quota keys idempotently while leaving status token and other users untouched", async () => {
      const scope = randomUUID();
      const userId = `redis-verify-j1-${scope}`;
      const otherUserId = `redis-verify-j1-other-${scope}`;
      const otpHash = sha256(`otp-j1-${scope}`);
      const tokenHash = sha256(`tok-j1-${scope}`);
      const otherTokenHash = sha256(`tok-j1-other-${scope}`);
      trackUserScope(userId, [tokenHash]);
      trackUserScope(otherUserId, [otherTokenHash]);

      await store.storePendingVerification({
        userId,
        otpHash,
        verificationTokenHash: tokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 0,
        maxAttempts: 5,
      });
      await expect(
        store.issueResendOtp({
          userId,
          otpHash,
          issuanceId: `iss-j1-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 0,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });
      await expect(
        store.verifyAndReserveOtp({
          userId,
          submittedOtpHash: otpHash,
          lockToken: `lock-j1-${scope}`,
          lockTtlMs: 10_000,
        }),
      ).resolves.toBe("RESERVED");

      await store.storePendingVerification({
        userId: otherUserId,
        otpHash: sha256(`otp-j1-other-${scope}`),
        verificationTokenHash: otherTokenHash,
        otpTtlSeconds: 120,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      });

      await store.clearPendingVerification(userId);

      await expect(
        ctx.inspectorClient.get(otpKeyFor(userId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(lockKeyFor(userId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(resendKeyFor(userId)),
      ).resolves.toBeNull();

      // Independent verification status token and unrelated user remain intact
      await expect(
        ctx.inspectorClient.get(statusTokenKeyFor(tokenHash)),
      ).resolves.not.toBeNull();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(otherUserId)),
      ).resolves.not.toBeNull();

      // Idempotent on already-cleared or nonexistent user
      await expect(
        store.clearPendingVerification(userId),
      ).resolves.toBeUndefined();
      await expect(
        store.clearPendingVerification(`redis-verify-j1-none-${scope}`),
      ).resolves.toBeUndefined();
    });
  });

  describe("Test Group K – Malformed JSON resilience across all Lua scripts", () => {
    it("handles corrupted and non-object JSON safely across clearResendCooldown, verifyAndReserveOtp, consumeVerifiedOtp, issueResendOtp, and rollbackResendOtp", async () => {
      const scope = randomUUID();
      const clearUserId = `redis-verify-k-clear-${scope}`;
      const clearArrayUserId = `redis-verify-k-clear-arr-${scope}`;
      const verifyUserId = `redis-verify-k-verify-${scope}`;
      const consumeUserId = `redis-verify-k-cons-${scope}`;
      const resendUserId = `redis-verify-k-resend-${scope}`;
      const rollbackUserId = `redis-verify-k-roll-${scope}`;
      const ownerLock = `owner-lock-k-${scope}`;
      trackUserScope(clearUserId);
      trackUserScope(clearArrayUserId);
      trackUserScope(verifyUserId);
      trackUserScope(consumeUserId);
      trackUserScope(resendUserId);
      trackUserScope(rollbackUserId);

      // 1. clearResendCooldown cleans up malformed JSON & JSON array safely
      await ctx.inspectorClient.set(
        otpKeyFor(clearUserId),
        "{corrupted-json",
        "EX",
        60,
      );
      await expect(
        store.clearResendCooldown(clearUserId),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(clearUserId)),
      ).resolves.toBeNull();

      await ctx.inspectorClient.set(
        otpKeyFor(clearArrayUserId),
        "[1,2,3]",
        "EX",
        60,
      );
      await expect(
        store.clearResendCooldown(clearArrayUserId),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(clearArrayUserId)),
      ).resolves.toBeNull();

      // 2. verifyAndReserveOtp deletes corrupted record -> MISSING without setting lock
      await ctx.inspectorClient.set(
        otpKeyFor(verifyUserId),
        "{corrupted-verify",
        "EX",
        60,
      );
      await expect(
        store.verifyAndReserveOtp({
          userId: verifyUserId,
          submittedOtpHash: sha256(`otp-k-${scope}`),
          lockToken: `lock-k-${scope}`,
          lockTtlMs: 5_000,
        }),
      ).resolves.toBe("MISSING");
      await expect(
        ctx.inspectorClient.get(otpKeyFor(verifyUserId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(lockKeyFor(verifyUserId)),
      ).resolves.toBeNull();

      // 3. consumeVerifiedOtp with owning lock deletes both corrupted OTP and lock safely
      await ctx.inspectorClient.set(
        otpKeyFor(consumeUserId),
        "{corrupted-consume",
        "EX",
        60,
      );
      await ctx.inspectorClient.set(
        lockKeyFor(consumeUserId),
        ownerLock,
        "PX",
        5_000,
      );
      await expect(
        store.consumeVerifiedOtp(consumeUserId, ownerLock),
      ).resolves.toBeUndefined();
      await expect(
        ctx.inspectorClient.get(otpKeyFor(consumeUserId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(lockKeyFor(consumeUserId)),
      ).resolves.toBeNull();

      // 4. issueResendOtp discards corrupted OTP record, enforces quota, and stores a valid record
      const freshOtpHash = sha256(`fresh-k-${scope}`);
      await ctx.inspectorClient.set(
        otpKeyFor(resendUserId),
        "{corrupted-resend",
        "EX",
        60,
      );
      await expect(
        store.issueResendOtp({
          userId: resendUserId,
          otpHash: freshOtpHash,
          issuanceId: `iss-k-${scope}`,
          otpTtlSeconds: 120,
          resendCooldownSeconds: 30,
          maxAttempts: 5,
          maxResendsPerHour: 5,
          hourlyWindowSeconds: 60,
        }),
      ).resolves.toEqual({ status: "ISSUED" });
      await expect(
        ctx.inspectorClient.get(resendKeyFor(resendUserId)),
      ).resolves.toBe("1");
      const healedRecord = JSON.parse(
        (await ctx.inspectorClient.get(otpKeyFor(resendUserId))) as string,
      ) as Record<string, unknown>;
      expect(healedRecord.otp_hash).toBe(freshOtpHash);
      expect(healedRecord.consumed).toBe(false);

      // 5. rollbackResendOtp deletes corrupted OTP record -> NO_RECORD and leaves quota intact
      await ctx.inspectorClient.set(
        otpKeyFor(rollbackUserId),
        "{corrupted-rollback",
        "EX",
        60,
      );
      await ctx.inspectorClient.set(resendKeyFor(rollbackUserId), "2", "EX", 60);
      await expect(
        store.rollbackResendOtp(
          rollbackUserId,
          sha256(`otp-roll-k-${scope}`),
          `iss-roll-k-${scope}`,
        ),
      ).resolves.toBe("NO_RECORD");
      await expect(
        ctx.inspectorClient.get(otpKeyFor(rollbackUserId)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(resendKeyFor(rollbackUserId)),
      ).resolves.toBe("2");
    });
  });
});
