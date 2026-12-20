import { createHash, randomUUID } from "node:crypto";
import { RedisAuthSessionStore } from "../../src/infrastructure/messaging/redis-auth-session.store";
import {
  createIndependentStores,
  createRedisTestContext,
  waitForRedisKeyExpiry,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const sessionKeyFor = (userId: string, familyId: string): string =>
  `auth:refresh:${userId}:${familyId}`;
const familiesKeyFor = (userId: string): string =>
  `auth:user_families:${userId}`;
const revokedUserKeyFor = (userId: string): string =>
  `auth:revoked_user:${userId}`;

describe("RedisAuthSessionStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let store: RedisAuthSessionStore;

  const trackUserScope = (userId: string, familyIds: string[]): void => {
    ctx.trackKeys(
      familiesKeyFor(userId),
      revokedUserKeyFor(userId),
      ...familyIds.map((familyId) => sessionKeyFor(userId, familyId)),
    );
  };

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    store = new RedisAuthSessionStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  describe("Group A – Session creation and missing-record behavior", () => {
    it("stores a new active refresh session family, tracks it in user_families set, and applies TTLs", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-a1-${scope}`;
      const familyId = `fam-a1-${scope}`;
      const tokenHash = sha256(`rt-a1-${scope}`);
      trackUserScope(userId, [familyId]);

      const beforeMs = Date.now();
      const outcome = await store.storeRefreshSession({
        userId,
        familyId,
        refreshTokenHash: tokenHash,
        ttlSeconds: 120,
      });
      const afterMs = Date.now();

      expect(outcome).toBe("STORED");

      const rawSession = await ctx.inspectorClient.get(
        sessionKeyFor(userId, familyId),
      );
      expect(rawSession).not.toBeNull();
      const parsed = JSON.parse(rawSession as string) as Record<
        string,
        unknown
      >;
      expect(parsed).toMatchObject({
        token_hash: tokenHash,
        user_id: userId,
        family_id: familyId,
        status: "ACTIVE",
      });
      expect(typeof parsed.created_at).toBe("string");
      expect(typeof parsed.expires_at).toBe("string");
      expect(parsed.expires_at_ms as number).toBeGreaterThanOrEqual(
        beforeMs + 120_000,
      );
      expect(parsed.expires_at_ms as number).toBeLessThanOrEqual(
        afterMs + 120_000,
      );

      await expect(
        ctx.inspectorClient.smembers(familiesKeyFor(userId)),
      ).resolves.toEqual([familyId]);

      const sessionPttl = await ctx.inspectorClient.pttl(
        sessionKeyFor(userId, familyId),
      );
      const familiesPttl = await ctx.inspectorClient.pttl(
        familiesKeyFor(userId),
      );
      expect(sessionPttl).toBeGreaterThan(100_000);
      expect(sessionPttl).toBeLessThanOrEqual(120_000);
      expect(familiesPttl).toBeGreaterThan(100_000);
      expect(familiesPttl).toBeLessThanOrEqual(120_000);
    });

    it("returns MISSING when rotating a non-existent session family", async () => {
      const scope = randomUUID();
      await expect(
        store.rotateRefreshSession({
          userId: `redis-sess-a2-${scope}`,
          familyId: `fam-missing-${scope}`,
          currentRefreshTokenHash: sha256(`cur-${scope}`),
          newRefreshTokenHash: sha256(`next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("MISSING");
    });
  });

  describe("Group B – Refresh-token rotation", () => {
    it("rotates valid token to new hash, preserves family metadata, and refreshes TTL", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-b1-${scope}`;
      const familyId = `fam-b1-${scope}`;
      const token1Hash = sha256(`rt1-${scope}`);
      const token2Hash = sha256(`rt2-${scope}`);
      const token3Hash = sha256(`rt3-${scope}`);
      trackUserScope(userId, [familyId]);

      await expect(
        store.storeRefreshSession({
          userId,
          familyId,
          refreshTokenHash: token1Hash,
          ttlSeconds: 30,
        }),
      ).resolves.toBe("STORED");

      const rotateOutcome = await store.rotateRefreshSession({
        userId,
        familyId,
        currentRefreshTokenHash: token1Hash,
        newRefreshTokenHash: token2Hash,
        ttlSeconds: 180,
      });
      expect(rotateOutcome).toBe("ROTATED");

      const updated = JSON.parse(
        (await ctx.inspectorClient.get(
          sessionKeyFor(userId, familyId),
        )) as string,
      ) as Record<string, unknown>;
      expect(updated).toMatchObject({
        token_hash: token2Hash,
        user_id: userId,
        family_id: familyId,
        status: "ACTIVE",
      });
      expect(typeof updated.rotated_at).toBe("string");

      const sessionPttl = await ctx.inspectorClient.pttl(
        sessionKeyFor(userId, familyId),
      );
      const familiesPttl = await ctx.inspectorClient.pttl(
        familiesKeyFor(userId),
      );
      expect(sessionPttl).toBeGreaterThan(160_000);
      expect(sessionPttl).toBeLessThanOrEqual(180_000);
      expect(familiesPttl).toBeGreaterThan(160_000);
      expect(familiesPttl).toBeLessThanOrEqual(180_000);

      // New token rotates cleanly
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: token2Hash,
          newRefreshTokenHash: token3Hash,
          ttlSeconds: 180,
        }),
      ).resolves.toBe("ROTATED");

      // Old token cannot be reused
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: token1Hash,
          newRefreshTokenHash: sha256(`rt-replay-${scope}`),
          ttlSeconds: 180,
        }),
      ).resolves.toBe("REUSE_DETECTED");
    });
  });

  describe("Group C – Concurrent rotation", () => {
    it("allows strictly one ROTATED winner across independent Redis connections and revokes family on replay", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-c1-${scope}`;
      const familyId = `fam-c1-${scope}`;
      const token1Hash = sha256(`rt-c1-1-${scope}`);
      trackUserScope(userId, [familyId]);

      await expect(
        store.storeRefreshSession({
          userId,
          familyId,
          refreshTokenHash: token1Hash,
          ttlSeconds: 120,
        }),
      ).resolves.toBe("STORED");

      const workerPool = await createIndependentStores(
        5,
        (client) => new RedisAuthSessionStore(client),
      );

      try {
        const candidateHashes = workerPool.stores.map((_, idx) =>
          sha256(`rt-c1-next-${idx}-${scope}`),
        );
        const outcomes = await Promise.all(
          workerPool.stores.map((workerStore, idx) =>
            workerStore.rotateRefreshSession({
              userId,
              familyId,
              currentRefreshTokenHash: token1Hash,
              newRefreshTokenHash: candidateHashes[idx],
              ttlSeconds: 120,
            }),
          ),
        );

        const rotatedIndices = outcomes
          .map((status, idx) => (status === "ROTATED" ? idx : -1))
          .filter((idx) => idx >= 0);
        const reuseCount = outcomes.filter(
          (status) => status === "REUSE_DETECTED",
        ).length;

        expect(rotatedIndices).toHaveLength(1);
        expect(reuseCount).toBe(4);

        // Concurrent stale attempts revoked the compromised family consistently
        const finalSession = JSON.parse(
          (await ctx.inspectorClient.get(
            sessionKeyFor(userId, familyId),
          )) as string,
        ) as Record<string, unknown>;
        expect(finalSession.status).toBe("REVOKED");
        expect(finalSession.token_hash).toBe("");
        await expect(
          ctx.inspectorClient.sismember(familiesKeyFor(userId), familyId),
        ).resolves.toBe(0);

        // Even the concurrent winner's rotated token cannot continue after family revocation
        await expect(
          store.rotateRefreshSession({
            userId,
            familyId,
            currentRefreshTokenHash: candidateHashes[rotatedIndices[0]],
            newRefreshTokenHash: sha256(`rt-c1-after-${scope}`),
            ttlSeconds: 120,
          }),
        ).resolves.toBe("REUSE_DETECTED");
      } finally {
        await workerPool.close();
      }
    });
  });

  describe("Group D – Refresh-token reuse detection", () => {
    it("revokes session family with KEEPTTL on stale token reuse and blocks subsequent rotation", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-d1-${scope}`;
      const familyId = `fam-d1-${scope}`;
      const token1Hash = sha256(`rt-d1-1-${scope}`);
      const token2Hash = sha256(`rt-d1-2-${scope}`);
      trackUserScope(userId, [familyId]);

      await store.storeRefreshSession({
        userId,
        familyId,
        refreshTokenHash: token1Hash,
        ttlSeconds: 120,
      });

      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: token1Hash,
          newRefreshTokenHash: token2Hash,
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");

      await new Promise((resolve) => setTimeout(resolve, 120));
      const pttlBeforeReuse = await ctx.inspectorClient.pttl(
        sessionKeyFor(userId, familyId),
      );

      // Reusing stale token1 triggers reuse detection
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: token1Hash,
          newRefreshTokenHash: sha256(`rt-d1-evil-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("REUSE_DETECTED");

      const revokedRecord = JSON.parse(
        (await ctx.inspectorClient.get(
          sessionKeyFor(userId, familyId),
        )) as string,
      ) as Record<string, unknown>;
      expect(revokedRecord.status).toBe("REVOKED");
      expect(revokedRecord.token_hash).toBe("");
      expect(typeof revokedRecord.revoked_at).toBe("string");

      const pttlAfterReuse = await ctx.inspectorClient.pttl(
        sessionKeyFor(userId, familyId),
      );
      expect(pttlAfterReuse).toBeGreaterThan(0);
      expect(pttlAfterReuse).toBeLessThanOrEqual(pttlBeforeReuse);

      await expect(
        ctx.inspectorClient.sismember(familiesKeyFor(userId), familyId),
      ).resolves.toBe(0);

      // Legitimate token2 is also blocked once family is REVOKED
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: token2Hash,
          newRefreshTokenHash: sha256(`rt-d1-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("REUSE_DETECTED");
    });
  });

  describe("Group E – Family revocation", () => {
    it("deletes target family session and set membership idempotently while leaving other families intact", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-e1-${scope}`;
      const family1 = `fam-e1-1-${scope}`;
      const family2 = `fam-e1-2-${scope}`;
      const token1 = sha256(`rt-e1-1-${scope}`);
      const token2 = sha256(`rt-e1-2-${scope}`);
      trackUserScope(userId, [family1, family2]);

      await store.storeRefreshSession({
        userId,
        familyId: family1,
        refreshTokenHash: token1,
        ttlSeconds: 120,
      });
      await store.storeRefreshSession({
        userId,
        familyId: family2,
        refreshTokenHash: token2,
        ttlSeconds: 120,
      });

      await store.revokeRefreshSessionFamily(userId, family1);

      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userId, family1)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.smembers(familiesKeyFor(userId)),
      ).resolves.toEqual([family2]);
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId: family1,
          currentRefreshTokenHash: token1,
          newRefreshTokenHash: sha256(`rt-e1-after-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("MISSING");

      // Idempotent on missing/already-revoked family
      await expect(
        store.revokeRefreshSessionFamily(userId, family1),
      ).resolves.toBeUndefined();

      // Unrelated family2 continues operating normally
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId: family2,
          currentRefreshTokenHash: token2,
          newRefreshTokenHash: sha256(`rt-e1-2-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
    });
  });

  describe("Group F – Revoke all user sessions", () => {
    it("deletes all user families including currentFamilyId and sets revocation watermark without affecting other users", async () => {
      const scope = randomUUID();
      const userA = `redis-sess-f1-a-${scope}`;
      const userB = `redis-sess-f1-b-${scope}`;
      const famA1 = `fam-a1-${scope}`;
      const famA2 = `fam-a2-${scope}`;
      const famAUnindexed = `fam-a3-unindexed-${scope}`;
      const famB1 = `fam-b1-${scope}`;
      const tokenB1 = sha256(`rt-f1-b-${scope}`);
      trackUserScope(userA, [famA1, famA2, famAUnindexed]);
      trackUserScope(userB, [famB1]);

      await store.storeRefreshSession({
        userId: userA,
        familyId: famA1,
        refreshTokenHash: sha256(`rt-a1-${scope}`),
        ttlSeconds: 120,
      });
      await store.storeRefreshSession({
        userId: userA,
        familyId: famA2,
        refreshTokenHash: sha256(`rt-a2-${scope}`),
        ttlSeconds: 120,
      });
      // Simulate a session key absent from the user_families set passed as currentFamilyId
      await ctx.inspectorClient.set(
        sessionKeyFor(userA, famAUnindexed),
        JSON.stringify({
          token_hash: sha256(`rt-a3-${scope}`),
          user_id: userA,
          family_id: famAUnindexed,
          status: "ACTIVE",
        }),
        "EX",
        120,
      );

      await store.storeRefreshSession({
        userId: userB,
        familyId: famB1,
        refreshTokenHash: tokenB1,
        ttlSeconds: 120,
      });

      const revokedBeforeMs = Date.now();
      await store.revokeAllUserSessions({
        userId: userA,
        currentFamilyId: famAUnindexed,
        accessRevocationTtlSeconds: 60,
        revokedBeforeMs,
      });

      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userA, famA1)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userA, famA2)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userA, famAUnindexed)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.exists(familiesKeyFor(userA)),
      ).resolves.toBe(0);

      await expect(store.getUserRevocationTimestamp(userA)).resolves.toBe(
        revokedBeforeMs,
      );
      const watermarkPttl = await ctx.inspectorClient.pttl(
        revokedUserKeyFor(userA),
      );
      expect(watermarkPttl).toBeGreaterThan(45_000);
      expect(watermarkPttl).toBeLessThanOrEqual(60_000);

      // User B sessions and watermark remain completely untouched
      await expect(store.getUserRevocationTimestamp(userB)).resolves.toBeNull();
      await expect(
        store.rotateRefreshSession({
          userId: userB,
          familyId: famB1,
          currentRefreshTokenHash: tokenB1,
          newRefreshTokenHash: sha256(`rt-f1-b-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
    });

    it("deletes all sessions without setting a revocation watermark when accessRevocationTtlSeconds is 0", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-f2-${scope}`;
      const family1 = `fam-f2-1-${scope}`;
      const family2 = `fam-f2-2-${scope}`;
      trackUserScope(userId, [family1, family2]);

      await store.storeRefreshSession({
        userId,
        familyId: family1,
        refreshTokenHash: sha256(`rt-f2-1-${scope}`),
        ttlSeconds: 120,
      });
      await store.storeRefreshSession({
        userId,
        familyId: family2,
        refreshTokenHash: sha256(`rt-f2-2-${scope}`),
        ttlSeconds: 120,
      });

      await store.revokeAllUserSessions({
        userId,
        currentFamilyId: family2,
        accessRevocationTtlSeconds: 0,
      });

      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userId, family1)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userId, family2)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.exists(familiesKeyFor(userId)),
      ).resolves.toBe(0);
      await expect(
        ctx.inspectorClient.exists(revokedUserKeyFor(userId)),
      ).resolves.toBe(0);
      await expect(store.getUserRevocationTimestamp(userId)).resolves.toBeNull();
      await expect(store.isUserRevoked(userId, Date.now())).resolves.toBe(
        false,
      );
    });
  });

  describe("Group G – Revocation watermark behavior", () => {
    it("evaluates issuedAt boundaries, monotonic advancement, longest TTL preservation, and guarded store/rotate", async () => {
      const scope = randomUUID();
      const userId = `redis-sess-g1-${scope}`;
      const familyId = `fam-g1-${scope}`;
      trackUserScope(userId, [familyId]);

      // Missing watermark
      await expect(
        store.getUserRevocationTimestamp(userId),
      ).resolves.toBeNull();
      await expect(store.isUserRevoked(userId, Date.now())).resolves.toBe(
        false,
      );

      const watermark1 = Date.now();
      await store.revokeAllUserSessions({
        userId,
        accessRevocationTtlSeconds: 30,
        revokedBeforeMs: watermark1,
      });

      await expect(store.getUserRevocationTimestamp(userId)).resolves.toBe(
        watermark1,
      );
      await expect(store.isUserRevoked(userId, watermark1 - 1)).resolves.toBe(
        true,
      );
      await expect(store.isUserRevoked(userId, watermark1)).resolves.toBe(true);
      await expect(store.isUserRevoked(userId, watermark1 + 1)).resolves.toBe(
        false,
      );
      await expect(store.isUserRevoked(userId)).resolves.toBe(true);

      // Repeat revoke with earlier/equal timestamp & shorter TTL advances monotonically and keeps longer TTL
      await store.revokeAllUserSessions({
        userId,
        accessRevocationTtlSeconds: 5,
        revokedBeforeMs: watermark1,
      });
      await expect(store.getUserRevocationTimestamp(userId)).resolves.toBe(
        watermark1 + 1,
      );
      const preservedPttl = await ctx.inspectorClient.pttl(
        revokedUserKeyFor(userId),
      );
      expect(preservedPttl).toBeGreaterThan(20_000);

      // storeRefreshSession rejects when revokedMs > expectedRevokedBeforeMs
      await expect(
        store.storeRefreshSession({
          userId,
          familyId,
          refreshTokenHash: sha256(`rt-g1-blocked-${scope}`),
          ttlSeconds: 120,
          expectedRevokedBeforeMs: watermark1,
        }),
      ).resolves.toBe("REVOKED");
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userId, familyId)),
      ).resolves.toBeNull();

      // storeRefreshSession succeeds when expectedRevokedBeforeMs matches current watermark
      const postWatermarkToken = sha256(`rt-g1-ok-${scope}`);
      const rotatedPostWatermarkToken = sha256(`rt-g1-rot-ok-${scope}`);
      await expect(
        store.storeRefreshSession({
          userId,
          familyId,
          refreshTokenHash: postWatermarkToken,
          ttlSeconds: 120,
          expectedRevokedBeforeMs: watermark1 + 1,
        }),
      ).resolves.toBe("STORED");

      // Guarded rotateRefreshSession succeeds when revokedMs <= expectedRevokedBeforeMs
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: postWatermarkToken,
          newRefreshTokenHash: rotatedPostWatermarkToken,
          ttlSeconds: 120,
          expectedRevokedBeforeMs: watermark1 + 1,
        }),
      ).resolves.toBe("ROTATED");

      // Advance watermark again, then guarded rotateRefreshSession rejects & deletes session
      await store.revokeAllUserSessions({
        userId,
        accessRevocationTtlSeconds: 30,
        revokedBeforeMs: watermark1 + 1,
      });
      await store.storeRefreshSession({
        userId,
        familyId,
        refreshTokenHash: rotatedPostWatermarkToken,
        ttlSeconds: 120,
        expectedRevokedBeforeMs: watermark1 + 2,
      });
      await expect(
        store.rotateRefreshSession({
          userId,
          familyId,
          currentRefreshTokenHash: rotatedPostWatermarkToken,
          newRefreshTokenHash: sha256(`rt-g1-next-${scope}`),
          ttlSeconds: 120,
          expectedRevokedBeforeMs: watermark1 + 1,
        }),
      ).resolves.toBe("MISSING");
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(userId, familyId)),
      ).resolves.toBeNull();
    });

    it("handles watermark expiration via Redis TTL and conservative fallback for non-numeric watermarks", async () => {
      const scope = randomUUID();
      const expUserId = `redis-sess-g2-exp-${scope}`;
      const corruptUserId = `redis-sess-g2-bad-${scope}`;
      trackUserScope(expUserId, []);
      trackUserScope(corruptUserId, []);

      await store.revokeAllUserSessions({
        userId: expUserId,
        accessRevocationTtlSeconds: 1,
        revokedBeforeMs: Date.now(),
      });
      await expect(
        store.getUserRevocationTimestamp(expUserId),
      ).resolves.not.toBeNull();

      await waitForRedisKeyExpiry(
        ctx.inspectorClient,
        revokedUserKeyFor(expUserId),
      );

      await expect(
        store.getUserRevocationTimestamp(expUserId),
      ).resolves.toBeNull();
      await expect(store.isUserRevoked(expUserId, Date.now())).resolves.toBe(
        false,
      );

      // Non-numeric watermark falls back conservatively to 1 -> revoked=true
      await ctx.inspectorClient.set(
        revokedUserKeyFor(corruptUserId),
        "corrupt-watermark",
        "EX",
        60,
      );
      await expect(store.getUserRevocationTimestamp(corruptUserId)).resolves.toBe(
        1,
      );
      await expect(
        store.isUserRevoked(corruptUserId, Date.now() + 100_000),
      ).resolves.toBe(true);
    });
  });

  describe("Group H – Expiration and malformed data", () => {
    it("returns MISSING after Redis TTL eviction, EXPIRED on expired timestamp, and cleans corrupted JSON safely", async () => {
      const scope = randomUUID();
      const ttlUserId = `redis-sess-h1-ttl-${scope}`;
      const expMsUserId = `redis-sess-h1-expms-${scope}`;
      const corruptUserId = `redis-sess-h1-bad-${scope}`;
      const unrelatedUserId = `redis-sess-h1-ok-${scope}`;
      const ttlFam = `fam-ttl-${scope}`;
      const expMsFam = `fam-expms-${scope}`;
      const corruptFam = `fam-bad-${scope}`;
      const unrelatedFam = `fam-ok-${scope}`;
      const ttlToken = sha256(`rt-h1-ttl-${scope}`);
      const expMsToken = sha256(`rt-h1-expms-${scope}`);
      const unrelatedToken = sha256(`rt-h1-ok-${scope}`);
      trackUserScope(ttlUserId, [ttlFam]);
      trackUserScope(expMsUserId, [expMsFam]);
      trackUserScope(corruptUserId, [corruptFam]);
      trackUserScope(unrelatedUserId, [unrelatedFam]);

      await store.storeRefreshSession({
        userId: unrelatedUserId,
        familyId: unrelatedFam,
        refreshTokenHash: unrelatedToken,
        ttlSeconds: 120,
      });

      // 1. Redis TTL expiry
      await store.storeRefreshSession({
        userId: ttlUserId,
        familyId: ttlFam,
        refreshTokenHash: ttlToken,
        ttlSeconds: 1,
      });
      await waitForRedisKeyExpiry(
        ctx.inspectorClient,
        sessionKeyFor(ttlUserId, ttlFam),
      );
      await expect(
        store.rotateRefreshSession({
          userId: ttlUserId,
          familyId: ttlFam,
          currentRefreshTokenHash: ttlToken,
          newRefreshTokenHash: sha256(`rt-h1-ttl-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("MISSING");

      // 2. Logical expires_at_ms expiry before Redis TTL eviction
      await store.storeRefreshSession({
        userId: expMsUserId,
        familyId: expMsFam,
        refreshTokenHash: expMsToken,
        ttlSeconds: 120,
      });
      const rawExp = await ctx.inspectorClient.get(
        sessionKeyFor(expMsUserId, expMsFam),
      );
      const parsedExp = JSON.parse(rawExp as string) as Record<string, unknown>;
      parsedExp.expires_at_ms = Date.now() - 1_000;
      await ctx.inspectorClient.set(
        sessionKeyFor(expMsUserId, expMsFam),
        JSON.stringify(parsedExp),
        "KEEPTTL",
      );

      await expect(
        store.rotateRefreshSession({
          userId: expMsUserId,
          familyId: expMsFam,
          currentRefreshTokenHash: expMsToken,
          newRefreshTokenHash: sha256(`rt-h1-expms-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("EXPIRED");
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(expMsUserId, expMsFam)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.sismember(familiesKeyFor(expMsUserId), expMsFam),
      ).resolves.toBe(0);

      // 3. Corrupted JSON in sessionKey
      await ctx.inspectorClient.set(
        sessionKeyFor(corruptUserId, corruptFam),
        "{invalid-json",
        "EX",
        60,
      );
      await ctx.inspectorClient.sadd(familiesKeyFor(corruptUserId), corruptFam);
      await expect(
        store.rotateRefreshSession({
          userId: corruptUserId,
          familyId: corruptFam,
          currentRefreshTokenHash: sha256(`rt-h1-bad-${scope}`),
          newRefreshTokenHash: sha256(`rt-h1-bad-next-${scope}`),
          ttlSeconds: 60,
        }),
      ).resolves.toBe("MISSING");
      await expect(
        ctx.inspectorClient.get(sessionKeyFor(corruptUserId, corruptFam)),
      ).resolves.toBeNull();
      await expect(
        ctx.inspectorClient.sismember(
          familiesKeyFor(corruptUserId),
          corruptFam,
        ),
      ).resolves.toBe(0);

      // Unrelated session remains untouched
      await expect(
        store.rotateRefreshSession({
          userId: unrelatedUserId,
          familyId: unrelatedFam,
          currentRefreshTokenHash: unrelatedToken,
          newRefreshTokenHash: sha256(`rt-h1-ok-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
    });
  });

  describe("Group I – Session-family and user isolation", () => {
    it("isolates rotation, reuse-revocation, and family deletion across families and users", async () => {
      const scope = randomUUID();
      const userA = `redis-sess-i1-a-${scope}`;
      const userB = `redis-sess-i1-b-${scope}`;
      const sharedFamName = `shared-fam-${scope}`;
      const otherFamA = `other-fam-a-${scope}`;
      const tokenA1 = sha256(`rt-i1-a1-${scope}`);
      const tokenA1Next = sha256(`rt-i1-a1-next-${scope}`);
      const tokenA2 = sha256(`rt-i1-a2-${scope}`);
      const tokenB1 = sha256(`rt-i1-b1-${scope}`);
      trackUserScope(userA, [sharedFamName, otherFamA]);
      trackUserScope(userB, [sharedFamName]);

      await store.storeRefreshSession({
        userId: userA,
        familyId: sharedFamName,
        refreshTokenHash: tokenA1,
        ttlSeconds: 120,
      });
      await store.storeRefreshSession({
        userId: userA,
        familyId: otherFamA,
        refreshTokenHash: tokenA2,
        ttlSeconds: 120,
      });
      await store.storeRefreshSession({
        userId: userB,
        familyId: sharedFamName,
        refreshTokenHash: tokenB1,
        ttlSeconds: 120,
      });

      // Trigger reuse revocation on (userA, sharedFamName)
      await expect(
        store.rotateRefreshSession({
          userId: userA,
          familyId: sharedFamName,
          currentRefreshTokenHash: tokenA1,
          newRefreshTokenHash: tokenA1Next,
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
      await expect(
        store.rotateRefreshSession({
          userId: userA,
          familyId: sharedFamName,
          currentRefreshTokenHash: tokenA1,
          newRefreshTokenHash: sha256(`rt-i1-reuse-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("REUSE_DETECTED");

      // Other family of userA and same familyId on userB remain ACTIVE and rotatable
      await expect(
        store.rotateRefreshSession({
          userId: userA,
          familyId: otherFamA,
          currentRefreshTokenHash: tokenA2,
          newRefreshTokenHash: sha256(`rt-i1-a2-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
      await expect(
        store.rotateRefreshSession({
          userId: userB,
          familyId: sharedFamName,
          currentRefreshTokenHash: tokenB1,
          newRefreshTokenHash: sha256(`rt-i1-b1-next-${scope}`),
          ttlSeconds: 120,
        }),
      ).resolves.toBe("ROTATED");
    });
  });
});
