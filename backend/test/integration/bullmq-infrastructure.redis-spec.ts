import { getQueueToken } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { Job, type Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import { BullmqConnectionService } from "../../src/infrastructure/messaging/bullmq/bullmq-connection.service";
import { QueuesModule } from "../../src/modules/queues/queues.module";
import { resolveSafeRedisTestUrl } from "../helpers/redis-test-env";
import {
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(25_000);

const SMOKE_QUEUE_NAME = "infra-smoke";

describe("BullMQ Core Infrastructure (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let redisTestUrl: string;

  beforeAll(async () => {
    redisTestUrl = resolveSafeRedisTestUrl();
    ctx = await createRedisTestContext();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("connects via dedicated Redis config, registers a queue, enqueues and retrieves a job under unique prefix, and cleans up on shutdown", async () => {
    const scope = randomUUID();
    const testPrefix = `trytrial:bull:test:${scope}`;

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        QueuesModule.forRoot({ enabled: true, prefix: testPrefix }),
        QueuesModule.registerQueue({ name: SMOKE_QUEUE_NAME }),
      ],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          if (key === "NODE_ENV") return "test";
          if (key === "REDIS_TEST_URL") return redisTestUrl;
          return undefined;
        },
      })
      .compile();

    const app = moduleRef.createNestApplication();
    app.enableShutdownHooks();

    let queue: Queue | undefined;
    try {
      await app.init();

      const connectionService = moduleRef.get(BullmqConnectionService);
      expect(connectionService.isEnabled()).toBe(true);
      expect(connectionService.getSource()).toBe("REDIS_TEST_URL");
      expect(connectionService.getPrefix()).toBe(testPrefix);

      queue = moduleRef.get<Queue>(getQueueToken(SMOKE_QUEUE_NAME));
      connectionService.attachErrorLogger(queue, SMOKE_QUEUE_NAME);
      await queue.waitUntilReady();
      await expect(queue.getJobCounts("wait", "active")).resolves.toMatchObject({
        wait: 0,
        active: 0,
      });

      const jobId = `smoke-${scope}`;
      const addedJob = await queue.add(
        "smoke-check",
        { scope, ok: true },
        { jobId },
      );
      expect(addedJob.id).toBe(jobId);

      const fetchedJob = await Job.fromId(queue, jobId);
      expect(fetchedJob).toBeDefined();
      expect(fetchedJob?.name).toBe("smoke-check");
      expect(fetchedJob?.data).toEqual({ scope, ok: true });

      const prefixedKeys = await ctx.inspectorClient.keys(`${testPrefix}:*`);
      expect(prefixedKeys.length).toBeGreaterThan(0);
    } finally {
      if (queue) {
        await queue.obliterate({ force: true }).catch(() => undefined);
      }
      await app.close();
    }

    const remainingKeys = await ctx.inspectorClient.keys(`${testPrefix}:*`);
    expect(remainingKeys).toEqual([]);
  });

  it("fails clearly when BullMQ is enabled in test mode without REDIS_TEST_URL (no REDIS_URL fallback)", async () => {
    await expect(
      Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          QueuesModule.forRoot({ enabled: true }),
        ],
      })
        .overrideProvider(ConfigService)
        .useValue({
          get: (key: string) => {
            if (key === "NODE_ENV") return "test";
            if (key === "REDIS_URL") return redisTestUrl;
            return undefined;
          },
        })
        .compile(),
    ).rejects.toThrow(/REDIS_TEST_URL environment variable is required/);
  });
});
