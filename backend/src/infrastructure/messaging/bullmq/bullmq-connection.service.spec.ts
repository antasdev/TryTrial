import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { EventEmitter } from "node:events";
import type { IAppLogger } from "../../../application/interfaces/app-logger.interface";
import { QueuesModule } from "../../../modules/queues/queues.module";
import { RedisClientService } from "../redis-client.service";
import { BullmqConnectionService } from "./bullmq-connection.service";
import {
  BULLMQ_DEFAULT_PREFIX,
  parseBullmqRedisUrlToConnectionOptions,
  resolveBullmqConfig,
  sanitizeBullmqErrorMessage,
} from "./bullmq-redis-config";

const makeConfig = (values: Record<string, string | undefined>): ConfigService =>
  ({
    get: (key: string) => values[key],
  }) as unknown as ConfigService;

describe("BullMQ Redis Configuration & BullmqConnectionService", () => {
  it("parses dedicated redis:// and rediss:// URLs with maxRetriesPerRequest: null, TLS, and no keyPrefix", () => {
    const localOpts = parseBullmqRedisUrlToConnectionOptions(
      "redis://127.0.0.1:6379",
      { requireTlsForRemote: true },
    );
    expect(localOpts).toMatchObject({
      host: "127.0.0.1",
      port: 6379,
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
    expect("keyPrefix" in localOpts).toBe(false);
    expect("tls" in localOpts).toBe(false);

    const remoteTlsOpts = parseBullmqRedisUrlToConnectionOptions(
      "rediss://default:my%2Bsecret@bull-prod.upstash.io:6380/2",
      { requireTlsForRemote: true },
    );
    expect(remoteTlsOpts).toMatchObject({
      host: "bull-prod.upstash.io",
      port: 6380,
      username: "default",
      password: "my+secret",
      db: 2,
      tls: { servername: "bull-prod.upstash.io" },
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
    expect(typeof remoteTlsOpts.retryStrategy).toBe("function");
    expect(remoteTlsOpts.retryStrategy?.(1)).toBe(250);
    expect(remoteTlsOpts.retryStrategy?.(50)).toBe(5_000);
  });

  it("rejects non-localhost plain redis:// when TLS is required and invalid schemes/ports", () => {
    expect(() =>
      parseBullmqRedisUrlToConnectionOptions(
        "redis://remote.upstash.io:6379",
        { requireTlsForRemote: true },
      ),
    ).toThrow(/approved localhost addresses/);

    expect(() =>
      parseBullmqRedisUrlToConnectionOptions("http://127.0.0.1:6379", {
        requireTlsForRemote: false,
      }),
    ).toThrow(/must use rediss:\/\/ or redis:\/\//);

    expect(() =>
      parseBullmqRedisUrlToConnectionOptions("redis://127.0.0.1:6379/notadb", {
        requireTlsForRemote: false,
      }),
    ).toThrow(/database index/);
  });

  it("resolves BULLMQ_REDIS_URL in development/production and REDIS_TEST_URL in test without falling back to REDIS_URL", () => {
    const devResolved = resolveBullmqConfig(
      makeConfig({
        NODE_ENV: "development",
        REDIS_URL: "rediss://default:auth@auth-dev.upstash.io:6379",
        BULLMQ_REDIS_URL: "redis://localhost:6379",
      }),
    );
    expect(devResolved.enabled).toBe(true);
    expect(devResolved.source).toBe("BULLMQ_REDIS_URL");
    expect(devResolved.prefix).toBe(BULLMQ_DEFAULT_PREFIX);
    expect(devResolved.connectionOptions).toMatchObject({
      host: "localhost",
      port: 6379,
      maxRetriesPerRequest: null,
    });

    const testResolved = resolveBullmqConfig(
      makeConfig({
        NODE_ENV: "test",
        REDIS_URL: "rediss://default:auth@auth-dev.upstash.io:6379",
        BULLMQ_REDIS_URL: "rediss://default:other@other-dev.upstash.io:6379",
        REDIS_TEST_URL: "redis://127.0.0.1:6379",
      }),
      { enabled: true, prefix: "trytrial:bull:test:1" },
    );
    expect(testResolved.enabled).toBe(true);
    expect(testResolved.source).toBe("REDIS_TEST_URL");
    expect(testResolved.prefix).toBe("trytrial:bull:test:1");
    expect(testResolved.connectionOptions).toMatchObject({
      host: "127.0.0.1",
      port: 6379,
    });
  });

  it("fails clearly when BullMQ is enabled without its dedicated URL, never falling back to REDIS_URL", () => {
    expect(() =>
      resolveBullmqConfig(
        makeConfig({
          NODE_ENV: "development",
          BULLMQ_ENABLED: "true",
          REDIS_URL: "redis://127.0.0.1:6379",
        }),
      ),
    ).toThrow(/BULLMQ_REDIS_URL environment variable is required/);

    expect(() =>
      resolveBullmqConfig(
        makeConfig({
          NODE_ENV: "test",
          BULLMQ_ENABLED: "true",
          REDIS_URL: "redis://127.0.0.1:6379",
          BULLMQ_REDIS_URL: "redis://127.0.0.1:6379",
        }),
      ),
    ).toThrow(/REDIS_TEST_URL environment variable is required/);

    expect(() =>
      resolveBullmqConfig(
        makeConfig({
          NODE_ENV: "test",
          REDIS_URL: "redis://localhost:6379",
          REDIS_TEST_URL: "redis://127.0.0.1:6379",
        }),
        { enabled: true },
      ),
    ).toThrow(/Refusing to run BullMQ in test mode/);
  });

  it("stays safely disabled when unconfigured and supplies non-routable lazy sentinel options", () => {
    const logger: jest.Mocked<IAppLogger> = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const service = new BullmqConnectionService(
      makeConfig({ NODE_ENV: "test" }),
      logger,
    );
    service.onModuleInit();

    expect(service.isEnabled()).toBe(false);
    expect(service.getSource()).toBe("DISABLED");
    expect(logger.info).not.toHaveBeenCalled();

    const rootOptions = service.createBullRootModuleOptions();
    expect(rootOptions.prefix).toBe("trytrial:bull");
    expect(rootOptions.connection).toMatchObject({
      host: "bullmq-disabled.invalid",
      port: 6379,
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
  });

  it("redacts sensitive credentials in logged Redis errors and throttles repeated identical errors", () => {
    const logger: jest.Mocked<IAppLogger> = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const sanitized = sanitizeBullmqErrorMessage(
      new Error(
        "connect failed rediss://default:topsecret@example.upstash.io:6379?password=abc&token=xyz",
      ),
    );
    expect(sanitized.message).not.toContain("topsecret");
    expect(sanitized.message).not.toContain("abc");
    expect(sanitized.message).not.toContain("xyz");
    expect(sanitized.message).toContain("rediss://[REDACTED]@");
    expect(sanitized.message).toContain("password=[REDACTED]");

    const service = new BullmqConnectionService(
      makeConfig({
        NODE_ENV: "development",
        BULLMQ_REDIS_URL: "redis://127.0.0.1:6379",
      }),
      logger,
    );
    service.onModuleInit();

    const emitter = new EventEmitter();
    service.attachErrorLogger(emitter, "infra-smoke");

    const repeatedError = new Error(
      "connect ECONNREFUSED rediss://user:secret-pass@host:6379",
    );
    emitter.emit("error", repeatedError);
    emitter.emit("error", repeatedError);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      "BullMQ Redis error occurred",
      expect.objectContaining({
        context: "infra-smoke",
        errorName: "Error",
        message: expect.not.stringContaining("secret-pass") as string,
      }),
    );

    service.onModuleDestroy();
  });

  it("initializes and shuts down QueuesModule cleanly without touching or depending on RedisClientService", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [QueuesModule.forRoot({ enabled: false })],
    })
      .overrideProvider(ConfigService)
      .useValue(makeConfig({ NODE_ENV: "test" }))
      .compile();

    const app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const bullConnectionService = moduleRef.get(BullmqConnectionService);
    const destroySpy = jest.spyOn(bullConnectionService, "onModuleDestroy");

    expect(bullConnectionService.isEnabled()).toBe(false);
    expect(() => moduleRef.get(RedisClientService)).toThrow();

    await app.close();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });
});
