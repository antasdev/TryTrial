import { createHash, randomUUID } from "node:crypto";
import { RedisOAuthStateStore } from "../../src/infrastructure/messaging/redis-oauth-state.store";
import {
  createIndependentStores,
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(20_000);

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

describe("RedisOAuthStateStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let oauthStateStore: RedisOAuthStateStore;

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    oauthStateStore = new RedisOAuthStateStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("stores OAuth state with TTL, returns all fields, deletes key, and guarantees single-use across independent connections", async () => {
    const scope = randomUUID();
    const stateHash = sha256(scope);
    const key = `auth:oauth:google:state:${stateHash}`;
    const nonceHash = sha256(`nonce-${scope}`);
    const codeVerifier = `verifier-${scope}`;
    const cookieBindingHash = sha256(`cookie-${scope}`);
    ctx.trackKeys(key);

    await oauthStateStore.storeState({
      stateHash,
      nonceHash,
      codeVerifier,
      cookieBindingHash,
      redirectPath: "/passport",
      ttlSeconds: 600,
    });

    const pttl = await ctx.inspectorClient.pttl(key);
    expect(pttl).toBeGreaterThan(580_000);
    expect(pttl).toBeLessThanOrEqual(600_000);

    const workerPool = await createIndependentStores(
      5,
      (client) => new RedisOAuthStateStore(client),
    );

    try {
      const results = await Promise.all(
        workerPool.stores.map((workerStore) =>
          workerStore.consumeState(stateHash),
        ),
      );

      const winners = results.filter((item) => item !== null);
      expect(winners).toHaveLength(1);
      expect(results.filter((item) => item === null)).toHaveLength(4);
      expect(winners[0]).toEqual({
        nonceHash,
        codeVerifier,
        cookieBindingHash,
        redirectPath: "/passport",
      });
    } finally {
      await workerPool.close();
    }

    await expect(ctx.inspectorClient.get(key)).resolves.toBeNull();
  });

  it("stores and returns redirectPath: null cleanly", async () => {
    const scope = randomUUID();
    const stateHash = sha256(`null-redirect-${scope}`);
    const key = `auth:oauth:google:state:${stateHash}`;
    const nonceHash = sha256(`nonce-null-${scope}`);
    const codeVerifier = `verifier-null-${scope}`;
    const cookieBindingHash = sha256(`cookie-null-${scope}`);
    ctx.trackKeys(key);

    await oauthStateStore.storeState({
      stateHash,
      nonceHash,
      codeVerifier,
      cookieBindingHash,
      redirectPath: null,
      ttlSeconds: 120,
    });

    await expect(oauthStateStore.consumeState(stateHash)).resolves.toEqual({
      nonceHash,
      codeVerifier,
      cookieBindingHash,
      redirectPath: null,
    });
    await expect(ctx.inspectorClient.get(key)).resolves.toBeNull();
  });

  it("returns null when consuming a missing OAuth state key", async () => {
    const missingHash = sha256(`missing-${randomUUID()}`);

    await expect(oauthStateStore.consumeState(missingHash)).resolves.toBeNull();
  });

  it("returns null after OAuth state expires via Redis TTL", async () => {
    const stateHash = sha256(`expired-${randomUUID()}`);
    ctx.trackKeys(`auth:oauth:google:state:${stateHash}`);

    await oauthStateStore.storeState({
      stateHash,
      nonceHash: sha256("nonce-exp"),
      codeVerifier: "verifier-exp",
      cookieBindingHash: sha256("cookie-exp"),
      redirectPath: "/passport",
      ttlSeconds: 1,
    });

    await new Promise((resolve) => setTimeout(resolve, 1200));

    await expect(oauthStateStore.consumeState(stateHash)).resolves.toBeNull();
  });

  it("returns null and deletes key safely when stored OAuth state JSON is corrupted or structurally invalid", async () => {
    const corruptHash = sha256(`corrupt-${randomUUID()}`);
    const corruptKey = `auth:oauth:google:state:${corruptHash}`;
    const invalidShapeHash = sha256(`invalid-shape-${randomUUID()}`);
    const invalidShapeKey = `auth:oauth:google:state:${invalidShapeHash}`;
    ctx.trackKeys(corruptKey, invalidShapeKey);

    await ctx.inspectorClient.set(corruptKey, "{invalid-json", "EX", 60);
    await expect(oauthStateStore.consumeState(corruptHash)).resolves.toBeNull();
    await expect(ctx.inspectorClient.get(corruptKey)).resolves.toBeNull();

    await ctx.inspectorClient.set(
      invalidShapeKey,
      JSON.stringify({
        nonce_hash: 123,
        code_verifier: "verifier",
        cookie_binding_hash: "cookie",
      }),
      "EX",
      60,
    );
    await expect(
      oauthStateStore.consumeState(invalidShapeHash),
    ).resolves.toBeNull();
    await expect(ctx.inspectorClient.get(invalidShapeKey)).resolves.toBeNull();
  });
});
