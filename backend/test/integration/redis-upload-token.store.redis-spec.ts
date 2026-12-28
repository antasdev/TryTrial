import type { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import type { IAppLogger } from "../../src/application/interfaces/app-logger.interface";
import { RedisClientService } from "../../src/infrastructure/messaging/redis-client.service";
import { RedisUploadTokenStore } from "../../src/infrastructure/messaging/redis-upload-token.store";
import { resolveSafeRedisTestUrl } from "../helpers/redis-test-env";
import {
  createIndependentStores,
  createRedisTestContext,
  waitForRedisKeyExpiry,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const consumedKeyFor = (jti: string): string => `upload:consumed_jti:${jti}`;

describe("RedisUploadTokenStore (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let uploadTokenStore: RedisUploadTokenStore;

  beforeAll(async () => {
    ctx = await createRedisTestContext();
    uploadTokenStore = new RedisUploadTokenStore(ctx.redisClientService);
  });

  afterEach(async () => {
    await ctx?.cleanupTrackedKeys();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("returns true on first consumption, false on replay, and stores userId with bounded TTL", async () => {
    const jti = randomUUID();
    const userId = randomUUID();
    const key = consumedKeyFor(jti);
    ctx.trackKeys(key);

    await expect(
      uploadTokenStore.consumeOnce({
        jti,
        userId,
        expiresInSeconds: 120,
      }),
    ).resolves.toBe(true);

    await expect(ctx.inspectorClient.get(key)).resolves.toBe(userId);
    const pttl = await ctx.inspectorClient.pttl(key);
    expect(pttl).toBeGreaterThan(100_000);
    expect(pttl).toBeLessThanOrEqual(120_000);

    await expect(
      uploadTokenStore.consumeOnce({
        jti,
        userId,
        expiresInSeconds: 120,
      }),
    ).resolves.toBe(false);
  });

  it("consumes distinct JTIs independently without cross-interference", async () => {
    const jtiA = randomUUID();
    const jtiB = randomUUID();
    const userId = randomUUID();
    ctx.trackKeys(consumedKeyFor(jtiA), consumedKeyFor(jtiB));

    await expect(
      uploadTokenStore.consumeOnce({
        jti: jtiA,
        userId,
        expiresInSeconds: 60,
      }),
    ).resolves.toBe(true);

    await expect(
      uploadTokenStore.consumeOnce({
        jti: jtiB,
        userId,
        expiresInSeconds: 60,
      }),
    ).resolves.toBe(true);

    await expect(
      uploadTokenStore.consumeOnce({
        jti: jtiA,
        userId,
        expiresInSeconds: 60,
      }),
    ).resolves.toBe(false);

    await expect(
      uploadTokenStore.consumeOnce({
        jti: jtiB,
        userId,
        expiresInSeconds: 60,
      }),
    ).resolves.toBe(false);
  });

  it("enforces atomic single-use jti consumption across concurrent independent Redis connections", async () => {
    const jti = randomUUID();
    const userId = randomUUID();
    const key = consumedKeyFor(jti);
    ctx.trackKeys(key);

    const workerPool = await createIndependentStores(
      5,
      (client) => new RedisUploadTokenStore(client),
    );

    try {
      const results = await Promise.all(
        workerPool.stores.map((workerStore) =>
          workerStore.consumeOnce({
            jti,
            userId,
            expiresInSeconds: 300,
          }),
        ),
      );

      expect(results.filter((res) => res === true)).toHaveLength(1);
      expect(results.filter((res) => res === false)).toHaveLength(4);

      const pttl = await ctx.inspectorClient.pttl(key);
      expect(pttl).toBeGreaterThan(280_000);
      expect(pttl).toBeLessThanOrEqual(300_000);
    } finally {
      await workerPool.close();
    }
  });

  it("expires consumed token records automatically after TTL without leaving permanent keys", async () => {
    const jti = randomUUID();
    const userId = randomUUID();
    const key = consumedKeyFor(jti);
    ctx.trackKeys(key);

    await expect(
      uploadTokenStore.consumeOnce({
        jti,
        userId,
        expiresInSeconds: 1,
      }),
    ).resolves.toBe(true);

    await expect(ctx.inspectorClient.exists(key)).resolves.toBe(1);
    await waitForRedisKeyExpiry(ctx.inspectorClient, key, 3_000);
    await expect(ctx.inspectorClient.exists(key)).resolves.toBe(0);
  });

  it("propagates Redis connection errors cleanly when client connection is closed or unavailable", async () => {
    const redisTestUrl = resolveSafeRedisTestUrl();
    const config = {
      get: (key: string): string | undefined => {
        if (key === "NODE_ENV") return "test";
        if (key === "REDIS_URL") return redisTestUrl;
        return undefined;
      },
    } as unknown as ConfigService;
    const logger: IAppLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const isolatedClient = new RedisClientService(config, logger);
    isolatedClient.onModuleInit();
    await isolatedClient.getReadyClient();
    await isolatedClient.onModuleDestroy();

    const disconnectedStore = new RedisUploadTokenStore(isolatedClient);

    await expect(
      disconnectedStore.consumeOnce({
        jti: randomUUID(),
        userId: randomUUID(),
        expiresInSeconds: 60,
      }),
    ).rejects.toThrow();
  });
});
