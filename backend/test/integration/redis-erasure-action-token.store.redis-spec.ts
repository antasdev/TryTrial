import { createHash, randomUUID } from "node:crypto";
import { RedisErasureActionTokenStore } from "../../src/infrastructure/messaging/redis-erasure-action-token.store";
import {
  createIndependentStores,
  createRedisTestContext,
  waitForRedisKeyExpiry,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

describe("RedisErasureActionTokenStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let store: RedisErasureActionTokenStore;

  const trackTokenScope = (...tokenHashes: string[]) => {
    for (const tokenHash of tokenHashes) {
      ctx.trackKeys(
        `auth:erasure_action:${tokenHash}`,
        `auth:erasure_action:lock:${tokenHash}`,
      );
    }
  };

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    store = new RedisErasureActionTokenStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("creates token hash record with default 900s TTL without storing raw token and reads non-destructively", async () => {
    const scope = randomUUID();
    const userId = `redis-user-${scope}`;
    const rawToken = `raw-erasure-token-${scope}`;
    const tokenHash = sha256(rawToken);
    trackTokenScope(tokenHash);

    await store.createToken({ userId, tokenHash });

    const tokenKey = `auth:erasure_action:${tokenHash}`;
    const ttl = await ctx.inspectorClient.ttl(tokenKey);
    expect(ttl).toBeGreaterThan(880);
    expect(ttl).toBeLessThanOrEqual(900);

    const storedRaw = await ctx.inspectorClient.get(tokenKey);
    expect(storedRaw).toBeTruthy();
    expect(storedRaw).not.toContain(rawToken);

    await expect(store.findToken(tokenHash)).resolves.toEqual({ userId });
    await expect(store.findToken(tokenHash)).resolves.toEqual({ userId });

    const ttlAfterLookups = await ctx.inspectorClient.ttl(tokenKey);
    expect(ttlAfterLookups).toBeGreaterThan(880);
  });

  it("returns null / MISSING for missing tokens and evicts expired tokens cleanly", async () => {
    const scope = randomUUID();
    const missingHash = sha256(`missing-${scope}`);
    await expect(store.findToken(missingHash)).resolves.toBeNull();
    await expect(
      store.reserveForCancellation({
        tokenHash: missingHash,
        lockToken: `lock-${scope}`,
      }),
    ).resolves.toEqual({ status: "MISSING" });

    const expiringHash = sha256(`expiring-${scope}`);
    trackTokenScope(expiringHash);
    await store.createToken({
      userId: `redis-user-${scope}`,
      tokenHash: expiringHash,
      ttlSeconds: 1,
    });

    await waitForRedisKeyExpiry(
      ctx.inspectorClient,
      `auth:erasure_action:${expiringHash}`,
      3_000,
    );

    await expect(store.findToken(expiringHash)).resolves.toBeNull();
    await expect(
      store.reserveForCancellation({
        tokenHash: expiringHash,
        lockToken: `lock-${scope}`,
      }),
    ).resolves.toEqual({ status: "MISSING" });
  });

  it("allows strictly one concurrent reservation across independent Redis connections and consumes cleanly on commit", async () => {
    const scope = randomUUID();
    const userId = `redis-user-${scope}`;
    const tokenHash = sha256(`concurrent-${scope}`);
    trackTokenScope(tokenHash);

    await store.createToken({
      userId,
      tokenHash,
      ttlSeconds: 120,
    });

    const lockA = `lock-a-${scope}`;
    const lockB = `lock-b-${scope}`;
    const independent = await createIndependentStores(
      2,
      (clientService) => new RedisErasureActionTokenStore(clientService),
    );

    try {
      const [resA, resB] = await Promise.all([
        independent.stores[0].reserveForCancellation({
          tokenHash,
          lockToken: lockA,
          lockTtlMs: 10_000,
        }),
        independent.stores[1].reserveForCancellation({
          tokenHash,
          lockToken: lockB,
          lockTtlMs: 10_000,
        }),
      ]);

      const outcomes = [resA, resB];
      const winners = outcomes.filter((o) => o.status === "RESERVED");
      const inProgress = outcomes.filter((o) => o.status === "IN_PROGRESS");

      expect(winners).toHaveLength(1);
      expect(inProgress).toHaveLength(1);
      expect(winners[0]).toEqual({ status: "RESERVED", userId });

      const winnerLock = resA.status === "RESERVED" ? lockA : lockB;
      const loserLock = resA.status === "RESERVED" ? lockB : lockA;

      // Wrong lock cannot commit or release winner's reservation
      await expect(
        store.commitReservation({ tokenHash, lockToken: loserLock }),
      ).resolves.toBe(false);
      await expect(
        store.releaseReservation({ tokenHash, lockToken: loserLock }),
      ).resolves.toBe(false);

      // Non-consuming lookup still works while lock is held
      await expect(store.findToken(tokenHash)).resolves.toEqual({ userId });

      // Winner commit consumes token & lock atomically
      await expect(
        store.commitReservation({ tokenHash, lockToken: winnerLock }),
      ).resolves.toBe(true);

      await expect(
        ctx.inspectorClient.exists(
          `auth:erasure_action:${tokenHash}`,
          `auth:erasure_action:lock:${tokenHash}`,
        ),
      ).resolves.toBe(0);

      // Replay attempts fail after commit
      await expect(store.findToken(tokenHash)).resolves.toBeNull();
      await expect(
        store.commitReservation({ tokenHash, lockToken: winnerLock }),
      ).resolves.toBe(false);
      await expect(
        store.reserveForCancellation({ tokenHash, lockToken: `lock-c-${scope}` }),
      ).resolves.toEqual({ status: "MISSING" });
    } finally {
      await independent.close();
    }
  });

  it("releases reservation on simulated DB failure so a subsequent cancellation can reserve and commit", async () => {
    const scope = randomUUID();
    const userId = `redis-user-${scope}`;
    const tokenHash = sha256(`release-${scope}`);
    trackTokenScope(tokenHash);

    await store.createToken({ userId, tokenHash, ttlSeconds: 120 });

    const lock1 = `lock-1-${scope}`;
    await expect(
      store.reserveForCancellation({
        tokenHash,
        lockToken: lock1,
        lockTtlMs: 10_000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId });

    // Simulated DB failure -> release lock
    await expect(
      store.releaseReservation({ tokenHash, lockToken: lock1 }),
    ).resolves.toBe(true);

    // Token remains intact and reservable
    await expect(store.findToken(tokenHash)).resolves.toEqual({ userId });
    const lock2 = `lock-2-${scope}`;
    await expect(
      store.reserveForCancellation({
        tokenHash,
        lockToken: lock2,
        lockTtlMs: 10_000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId });

    await expect(
      store.commitReservation({ tokenHash, lockToken: lock2 }),
    ).resolves.toBe(true);
  });

  it("recovers automatically when a reservation lease expires before commit without burning the token", async () => {
    const scope = randomUUID();
    const userId = `redis-user-${scope}`;
    const tokenHash = sha256(`lease-expiry-${scope}`);
    trackTokenScope(tokenHash);

    await store.createToken({ userId, tokenHash, ttlSeconds: 120 });

    const staleLock = `lock-stale-${scope}`;
    await expect(
      store.reserveForCancellation({
        tokenHash,
        lockToken: staleLock,
        lockTtlMs: 250,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId });

    await waitForRedisKeyExpiry(
      ctx.inspectorClient,
      `auth:erasure_action:lock:${tokenHash}`,
      2_500,
    );

    // Stale holder can no longer commit after lease expiry
    await expect(
      store.commitReservation({ tokenHash, lockToken: staleLock }),
    ).resolves.toBe(false);

    // New cancellation recovers and completes cleanly
    const freshLock = `lock-fresh-${scope}`;
    await expect(
      store.reserveForCancellation({
        tokenHash,
        lockToken: freshLock,
        lockTtlMs: 400,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId });

    // Owner can renew lease while stale lock cannot
    await expect(
      store.renewReservation({
        tokenHash,
        lockToken: staleLock,
        lockTtlMs: 2_000,
      }),
    ).resolves.toBe(false);

    await expect(
      store.renewReservation({
        tokenHash,
        lockToken: freshLock,
        lockTtlMs: 2_000,
      }),
    ).resolves.toBe(true);

    const renewedPttl = await ctx.inspectorClient.pttl(
      `auth:erasure_action:lock:${tokenHash}`,
    );
    expect(renewedPttl).toBeGreaterThan(500);

    await expect(
      store.commitReservation({ tokenHash, lockToken: freshLock }),
    ).resolves.toBe(true);
  });
});
