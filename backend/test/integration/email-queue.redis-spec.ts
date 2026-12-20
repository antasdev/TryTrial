import { getQueueToken } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { Job, type Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import type { TransactionalEmailJobPayload } from "../../src/application/dto/queued-email.dto";
import {
  EMAIL_QUEUE,
  type IEmailQueue,
} from "../../src/application/interfaces/email-queue.interface";
import {
  TRANSACTIONAL_EMAIL_SENDER,
  type ITransactionalEmailSender,
} from "../../src/application/interfaces/transactional-email-sender.interface";
import { EMAIL_QUEUE_NAME } from "../../src/infrastructure/messaging/bullmq/queues.constants";
import { NotificationsModule } from "../../src/modules/notifications/notifications.module";
import { QueuesModule } from "../../src/modules/queues/queues.module";
import { resolveSafeRedisTestUrl } from "../helpers/redis-test-env";
import {
  createRedisTestContext,
  type RedisTestContext,
} from "../helpers/redis-test.helper";

jest.setTimeout(30_000);

async function waitForJobTerminalState(
  queue: Queue<TransactionalEmailJobPayload>,
  jobId: string,
  expectedState: "completed" | "failed",
  timeoutMs: number = 10_000,
): Promise<Job<TransactionalEmailJobPayload>> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await Job.fromId<TransactionalEmailJobPayload>(queue, jobId);
    if (job) {
      const state = await job.getState();
      if (state === expectedState) {
        return job;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  throw new Error(
    `Timed out waiting for BullMQ job '${jobId}' to enter '${expectedState}' state.`,
  );
}

describe("Email Queue & Processor (Real Dedicated Redis Integration)", () => {
  let ctx: RedisTestContext;
  let redisTestUrl: string;

  beforeAll(async () => {
    redisTestUrl = resolveSafeRedisTestUrl();
    ctx = await createRedisTestContext();
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it("enqueues, processes, deduplicates, retries, and cleans up email-queue jobs against real Redis", async () => {
    const scope = randomUUID();
    const testPrefix = `trytrial:bull:test:${scope}`;

    const mockEmailSender: jest.Mocked<ITransactionalEmailSender> = {
      sendTransactionalEmail: jest
        .fn()
        .mockResolvedValue({ messageId: `smtp-${scope}` }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        QueuesModule.forRoot({ enabled: true, prefix: testPrefix }),
        NotificationsModule,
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
      .overrideProvider(TRANSACTIONAL_EMAIL_SENDER)
      .useValue(mockEmailSender)
      .compile();

    const app = moduleRef.createNestApplication();
    app.enableShutdownHooks();

    let queue: Queue<TransactionalEmailJobPayload> | undefined;
    try {
      await app.init();

      const emailQueuePort = moduleRef.get<IEmailQueue>(EMAIL_QUEUE);
      queue = moduleRef.get<Queue<TransactionalEmailJobPayload>>(
        getQueueToken(EMAIL_QUEUE_NAME),
      );
      await queue.waitUntilReady();

      // 1. Producer enqueues -> Processor processes -> Completed state + returnvalue
      const enqueued = await emailQueuePort.enqueueEmail(
        {
          type: "ACCOUNT_VERIFIED",
          to: "player@example.com",
          displayName: "Rahul Menon",
        },
        { idempotencyKey: `verified-${scope}` },
      );

      expect(enqueued.queueName).toBe(EMAIL_QUEUE_NAME);
      const completedJob = await waitForJobTerminalState(
        queue,
        enqueued.jobId,
        "completed",
      );
      expect(completedJob.opts.attempts).toBe(5);
      expect(completedJob.opts.backoff).toEqual({
        type: "exponential",
        delay: 5_000,
      });
      expect(completedJob.returnvalue).toEqual({
        delivered: true,
        type: "ACCOUNT_VERIFIED",
        messageId: `smtp-${scope}`,
      });

      // 2. Duplicate job with same idempotencyKey does not send a second email
      const duplicate = await emailQueuePort.enqueueEmail(
        {
          type: "ACCOUNT_VERIFIED",
          to: "player@example.com",
          displayName: "Rahul Menon",
        },
        { idempotencyKey: `verified-${scope}` },
      );
      expect(duplicate.jobId).toBe(enqueued.jobId);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(mockEmailSender.sendTransactionalEmail).toHaveBeenCalledTimes(1);

      // 3. Transient delivery failure follows exponential retry and succeeds on retry
      mockEmailSender.sendTransactionalEmail
        .mockRejectedValueOnce(new Error("Transient SMTP 421 error"))
        .mockResolvedValueOnce({ messageId: `retry-ok-${scope}` });

      const retryJob = await queue.add(
        "CLUB_INVITATION",
        {
          type: "CLUB_INVITATION",
          to: "scout@example.com",
          displayName: "Arjun",
          clubName: "Kochi FC",
          inviterName: "Coach",
        },
        {
          jobId: `retry-${scope}`,
          attempts: 3,
          backoff: { type: "exponential", delay: 60 },
        },
      );
      const recoveredJob = await waitForJobTerminalState(
        queue,
        String(retryJob.id),
        "completed",
      );
      expect(recoveredJob.attemptsMade).toBe(2);

      // 4. Exhausted retries enter failed state cleanly and remain inspectable
      mockEmailSender.sendTransactionalEmail.mockRejectedValue(
        new Error("Persistent SMTP outage"),
      );
      const failingJob = await queue.add(
        "TRIAL_REGISTRATION_CONFIRMED",
        {
          type: "TRIAL_REGISTRATION_CONFIRMED",
          to: "player@example.com",
          displayName: "Kiran",
          trialTitle: "District Trial",
          clubName: "Ernakulam DFA",
          trialDateIso: "2027-02-01T08:00:00.000Z",
        },
        {
          jobId: `fail-${scope}`,
          attempts: 2,
          backoff: { type: "exponential", delay: 50 },
        },
      );
      const failedJob = await waitForJobTerminalState(
        queue,
        String(failingJob.id),
        "failed",
      );
      expect(failedJob.attemptsMade).toBe(2);
      expect(failedJob.failedReason).toContain("Persistent SMTP outage");

      // 5. Invalid/tampered payload in Redis fails immediately as UnrecoverableError without retries
      const callsBeforeCorrupt =
        mockEmailSender.sendTransactionalEmail.mock.calls.length;
      const corruptJob = await queue.add(
        "CORRUPT_PAYLOAD",
        {
          type: "ACCOUNT_VERIFIED",
          to: "player@example.com",
          displayName: "Rahul",
          otp: "999999",
        } as unknown as TransactionalEmailJobPayload,
        {
          jobId: `corrupt-${scope}`,
          attempts: 5,
          backoff: { type: "exponential", delay: 5_000 },
        },
      );
      const failedCorruptJob = await waitForJobTerminalState(
        queue,
        String(corruptJob.id),
        "failed",
      );
      expect(failedCorruptJob.attemptsMade).toBe(1);
      expect(failedCorruptJob.failedReason).toContain(
        "Invalid transactional email job payload",
      );
      expect(mockEmailSender.sendTransactionalEmail).toHaveBeenCalledTimes(
        callsBeforeCorrupt,
      );

      // Keys exist strictly under unique testPrefix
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
});
