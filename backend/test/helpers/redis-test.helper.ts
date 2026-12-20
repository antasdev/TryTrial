import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import type { IAppLogger } from "../../src/application/interfaces/app-logger.interface";
import { RedisClientService } from "../../src/infrastructure/messaging/redis-client.service";
import { resolveSafeRedisTestUrl } from "./redis-test-env";

export interface RedisTestContext {
  redisClientService: RedisClientService;
  inspectorClient: Redis;
  logger: jest.Mocked<IAppLogger>;
  trackKeys: (...keys: string[]) => void;
  cleanupTrackedKeys: () => Promise<void>;
  close: () => Promise<void>;
}

function createTestRedisConfig(redisTestUrl: string): ConfigService {
  return {
    get: (key: string): string | undefined => {
      if (key === "NODE_ENV") return "test";
      if (key === "REDIS_URL") return redisTestUrl;
      return undefined;
    },
  } as unknown as ConfigService;
}

function createMockLogger(): jest.Mocked<IAppLogger> {
  return {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

export async function createIndependentStores<T>(
  count: number,
  factory: (clientService: RedisClientService) => T,
): Promise<{
  stores: T[];
  close: () => Promise<void>;
}> {
  const redisTestUrl = resolveSafeRedisTestUrl();
  const clientServices: RedisClientService[] = [];

  try {
    const stores: T[] = [];
    for (let i = 0; i < count; i += 1) {
      const clientService = new RedisClientService(
        createTestRedisConfig(redisTestUrl),
        createMockLogger(),
      );
      clientServices.push(clientService);
      clientService.onModuleInit();
      await clientService.getReadyClient();
      stores.push(factory(clientService));
    }

    return {
      stores,
      close: async () => {
        await Promise.all(
          clientServices.map((service) =>
            service.onModuleDestroy().catch(() => undefined),
          ),
        );
      },
    };
  } catch (error) {
    await Promise.all(
      clientServices.map((service) =>
        service.onModuleDestroy().catch(() => undefined),
      ),
    );
    throw error;
  }
}

export async function waitForRedisKeyExpiry(
  inspectorClient: Redis,
  key: string,
  timeoutMs: number = 2_500,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await inspectorClient.exists(key)) === 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for Redis key expiry.`,
  );
}

export async function createRedisTestContext(): Promise<RedisTestContext> {
  const redisTestUrl = resolveSafeRedisTestUrl();

  const config = createTestRedisConfig(redisTestUrl);
  const logger = createMockLogger();

  const redisClientService = new RedisClientService(config, logger);
  const inspectorClient = new Redis(redisTestUrl, {
    maxRetriesPerRequest: 2,
    lazyConnect: true,
  });

  try {
    redisClientService.onModuleInit();
    await inspectorClient.connect();
    await inspectorClient.ping();
  } catch (error) {
    await redisClientService.onModuleDestroy().catch(() => undefined);
    inspectorClient.disconnect();
    throw error;
  }

  const keysToDelete = new Set<string>();

  const trackKeys = (...keys: string[]): void => {
    for (const key of keys) {
      if (key.length > 0) {
        keysToDelete.add(key);
      }
    }
  };

  const cleanupTrackedKeys = async (): Promise<void> => {
    if (keysToDelete.size === 0) {
      return;
    }

    const keys = Array.from(keysToDelete);
    keysToDelete.clear();
    await inspectorClient.del(...keys);
  };

  const close = async (): Promise<void> => {
    await cleanupTrackedKeys().catch(() => undefined);
    await redisClientService.onModuleDestroy().catch(() => undefined);
    if (inspectorClient.status === "wait" || inspectorClient.status === "end") {
      inspectorClient.disconnect();
    } else {
      await inspectorClient.quit().catch(() => {
        inspectorClient.disconnect();
      });
    }
  };

  return {
    redisClientService,
    inspectorClient,
    logger,
    trackKeys,
    cleanupTrackedKeys,
    close,
  };
}
