import { EventEmitter } from "node:events";
import { ConfigService } from "@nestjs/config";
import type Redis from "ioredis";
import type { IAppLogger } from "../../application/interfaces/app-logger.interface";
import { RedisClientService } from "./redis-client.service";

class MockRedisClient extends EventEmitter {
  status = "wait";
  connect = jest.fn<Promise<void>, []>().mockImplementation(() => {
    this.status = "ready";
    return Promise.resolve();
  });
  quit = jest.fn<Promise<string>, []>().mockImplementation(() => {
    this.status = "end";
    return Promise.resolve("OK");
  });
  disconnect = jest.fn<void, []>().mockImplementation(() => {
    this.status = "end";
  });
}

let latestMockRedis: MockRedisClient | undefined;
let latestRedisOptions: Record<string, unknown> | undefined;

jest.mock("ioredis", () => {
  return {
    __esModule: true,
    default: jest.fn((_url: string, options: Record<string, unknown>) => {
      latestRedisOptions = options;
      latestMockRedis = new MockRedisClient();
      return latestMockRedis;
    }),
  };
});

describe("RedisClientService", () => {
  let logger: jest.Mocked<IAppLogger>;

  const createConfig = (
    values: Record<string, string | undefined>,
  ): ConfigService =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    latestMockRedis = undefined;
    latestRedisOptions = undefined;
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
  });

  it("registers a Redis error listener, handles emitted errors safely, and redacts secrets", () => {
    new RedisClientService(
      createConfig({
        NODE_ENV: "development",
        REDIS_URL:
          "rediss://default:super-secret-token@upstash.example.com:6379",
      }),
      logger,
    );

    expect(latestMockRedis).toBeDefined();
    expect(latestMockRedis?.listenerCount("error")).toBeGreaterThanOrEqual(1);
    expect(latestRedisOptions).toMatchObject({
      lazyConnect: true,
      connectTimeout: 5000,
      commandTimeout: 3000,
      socketTimeout: 10000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });

    expect(() => {
      latestMockRedis?.emit(
        "error",
        new Error(
          "connect ECONNREFUSED rediss://default:super-secret-token@upstash.example.com:6379",
        ),
      );
      latestMockRedis?.emit(
        "error",
        new Error(
          "connect ECONNREFUSED rediss://default:super-secret-token@upstash.example.com:6379",
        ),
      );
    }).not.toThrow();

    expect(logger.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain("super-secret-token");
    expect(logged).toContain("rediss://[REDACTED]@");
  });

  it("fails onModuleInit outside test mode when REDIS_URL is missing and does not fall back to localhost", () => {
    const service = new RedisClientService(
      createConfig({ NODE_ENV: "development" }),
      logger,
    );

    expect(latestMockRedis).toBeUndefined();
    expect(() => service.onModuleInit()).toThrow(
      "REDIS_URL environment variable is required.",
    );

    const testService = new RedisClientService(
      createConfig({ NODE_ENV: "test" }),
      logger,
    );
    expect(() => testService.onModuleInit()).not.toThrow();
    expect(latestMockRedis).toBeUndefined();
  });

  it("shuts down gracefully when connected and falls back to disconnect if quit fails", async () => {
    const service = new RedisClientService(
      createConfig({
        NODE_ENV: "development",
        REDIS_URL: "rediss://default:tok@upstash.example.com:6379",
      }),
      logger,
    );

    latestMockRedis!.status = "ready";
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(latestMockRedis?.quit).toHaveBeenCalledTimes(1);

    latestMockRedis!.status = "ready";
    latestMockRedis!.quit.mockRejectedValueOnce(new Error("Quit error"));
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(latestMockRedis?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("shuts down safely when already disconnected or unconfigured in test mode", async () => {
    const service = new RedisClientService(
      createConfig({
        NODE_ENV: "development",
        REDIS_URL: "rediss://default:tok@upstash.example.com:6379",
      }),
      logger,
    );

    latestMockRedis!.status = "wait";
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(latestMockRedis?.quit).not.toHaveBeenCalled();
    expect(latestMockRedis?.disconnect).toHaveBeenCalledTimes(1);

    const testService = new RedisClientService(
      createConfig({ NODE_ENV: "test" }),
      logger,
    );
    await expect(testService.onModuleDestroy()).resolves.toBeUndefined();
  });

  it("uses bounded reconnection delays and waits safely while connecting or reconnecting", async () => {
    const service = new RedisClientService(
      createConfig({
        NODE_ENV: "development",
        REDIS_URL: "rediss://default:tok@upstash.example.com:6379",
      }),
      logger,
    );

    const retryStrategy = latestRedisOptions?.retryStrategy as
      | ((times: number) => number | null)
      | undefined;
    expect(typeof retryStrategy).toBe("function");
    expect(retryStrategy?.(1)).toBe(250);
    expect(retryStrategy?.(100)).toBe(5000);

    latestMockRedis!.status = "reconnecting";
    const pendingClient: Promise<Redis> = service.getReadyClient();

    latestMockRedis!.status = "ready";
    latestMockRedis!.emit("ready");

    await expect(pendingClient).resolves.toBe(latestMockRedis);
    expect(latestMockRedis?.connect).not.toHaveBeenCalled();

    // Calling getReadyClient again reuses the single ready client without reconnecting
    await expect(service.getReadyClient()).resolves.toBe(latestMockRedis);
    expect(latestMockRedis?.connect).not.toHaveBeenCalled();

    await service.onModuleDestroy();
    expect(retryStrategy?.(1)).toBeNull();
  });
});
