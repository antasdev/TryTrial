import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import { createHash, randomUUID } from "node:crypto";
import type { IAppLogger } from "../src/application/interfaces/app-logger.interface";
import { RedisClientService } from "../src/infrastructure/messaging/redis-client.service";
import { RedisOAuthStateStore } from "../src/infrastructure/messaging/redis-oauth-state.store";

const dedicatedRedisUrl = process.env.REDIS_TEST_URL?.trim();
const runIfDedicatedRedis = dedicatedRedisUrl ? describe : describe.skip;

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

runIfDedicatedRedis(
  "RedisOAuthStateStore (Real Dedicated Redis Integration)",
  () => {
    let redisClientService: RedisClientService;
    let oauthStateStore: RedisOAuthStateStore;
    let inspectorClient: Redis;
    const keysToDelete = new Set<string>();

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
      oauthStateStore = new RedisOAuthStateStore(redisClientService);
      inspectorClient = new Redis(dedicatedRedisUrl as string, {
        maxRetriesPerRequest: 2,
      });
      await inspectorClient.ping();
    });

    afterEach(async () => {
      if (keysToDelete.size > 0) {
        await inspectorClient.del(...Array.from(keysToDelete));
        keysToDelete.clear();
      }
    });

    afterAll(async () => {
      await redisClientService.onModuleDestroy();
      await inspectorClient.quit();
    });

    it("stores OAuth state with TTL and guarantees single-use atomic consumption across concurrent requests", async () => {
      const stateHash = sha256(randomUUID());
      keysToDelete.add(`auth:oauth:google:state:${stateHash}`);

      await oauthStateStore.storeState({
        stateHash,
        nonceHash: sha256("nonce-1"),
        codeVerifier: "verifier-1",
        cookieBindingHash: sha256("cookie-1"),
        redirectPath: "/passport",
        ttlSeconds: 600,
      });

      const ttl = await inspectorClient.ttl(
        `auth:oauth:google:state:${stateHash}`,
      );
      expect(ttl).toBeGreaterThan(580);
      expect(ttl).toBeLessThanOrEqual(600);

      const results = await Promise.all([
        oauthStateStore.consumeState(stateHash),
        oauthStateStore.consumeState(stateHash),
        oauthStateStore.consumeState(stateHash),
      ]);

      const winners = results.filter((item) => item !== null);
      expect(winners).toHaveLength(1);
      expect(winners[0]?.redirectPath).toBe("/passport");
    });
  },
);
