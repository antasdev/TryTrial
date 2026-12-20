import type { Queue } from "bullmq";
import type { TransactionalEmailJobPayload } from "../../../application/dto/queued-email.dto";
import type { IAppLogger } from "../../../application/interfaces/app-logger.interface";
import type { BullmqConnectionService } from "./bullmq-connection.service";
import {
  BullmqEmailQueue,
  EMAIL_QUEUE_JOB_OPTIONS,
} from "./bullmq-email.queue";
import { EMAIL_QUEUE_NAME } from "./queues.constants";

describe("BullmqEmailQueue", () => {
  let mockQueue: {
    add: jest.Mock<
      Promise<{ id: string }>,
      [string, TransactionalEmailJobPayload, Record<string, unknown>]
    >;
  };
  let connectionService: jest.Mocked<
    Pick<BullmqConnectionService, "isEnabled" | "attachErrorLogger">
  >;
  let logger: jest.Mocked<IAppLogger>;
  let producer: BullmqEmailQueue;

  beforeEach(() => {
    mockQueue = {
      add: jest
        .fn<
          Promise<{ id: string }>,
          [string, TransactionalEmailJobPayload, Record<string, unknown>]
        >()
        .mockResolvedValue({ id: "job-101" }),
    };
    connectionService = {
      isEnabled: jest.fn(() => true),
      attachErrorLogger: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    producer = new BullmqEmailQueue(
      mockQueue as unknown as Queue<TransactionalEmailJobPayload>,
      connectionService as unknown as BullmqConnectionService,
      logger,
    );
    producer.onModuleInit();
  });

  it("attaches redacted queue error logging on module init", () => {
    expect(connectionService.attachErrorLogger).toHaveBeenCalledWith(
      mockQueue,
      EMAIL_QUEUE_NAME,
    );
  });

  it("validates payload, submits job to email-queue with retry/retention defaults, and omits jobId unless idempotencyKey is supplied", async () => {
    const result = await producer.enqueueEmail({
      type: "ACCOUNT_VERIFIED",
      to: " player@example.com ",
      displayName: "Rahul\nMenon",
    });

    expect(result).toEqual({
      jobId: "job-101",
      queueName: "email-queue",
    });
    expect(mockQueue.add).toHaveBeenCalledWith(
      "ACCOUNT_VERIFIED",
      {
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul Menon",
      },
      EMAIL_QUEUE_JOB_OPTIONS,
    );
    expect(EMAIL_QUEUE_JOB_OPTIONS).toMatchObject({
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: { age: 604_800, count: 2_000 },
    });
    // Sensitive recipient address and body must not be logged
    expect(logger.info).toHaveBeenCalledWith(
      "Enqueued transactional email job",
      {
        queue: "email-queue",
        jobId: "job-101",
        type: "ACCOUNT_VERIFIED",
      },
    );
  });

  it("passes deterministic jobId only when idempotencyKey is provided and rejects invalid idempotency keys", async () => {
    await producer.enqueueEmail(
      {
        type: "TRIAL_APPLICATION_STATUS",
        to: "player@example.com",
        displayName: "Rahul Menon",
        trialTitle: "KFA Trials",
        clubName: "Kerala FA",
        decision: "SELECTED",
      },
      { idempotencyKey: "trial-decision-app-42-selected", delayMs: 250 },
    );

    expect(mockQueue.add).toHaveBeenCalledWith(
      "TRIAL_APPLICATION_STATUS",
      expect.any(Object),
      expect.objectContaining({
        jobId: "trial-decision-app-42-selected",
        delay: 250,
      }),
    );

    await expect(
      producer.enqueueEmail(
        {
          type: "ACCOUNT_VERIFIED",
          to: "player@example.com",
          displayName: "Rahul",
        },
        { idempotencyKey: "bad:key:with:colon" },
      ),
    ).rejects.toThrow(/idempotencyKey/);
  });

  it("rejects forbidden/invalid payloads before enqueueing and fails clearly when BullMQ is disabled", async () => {
    await expect(
      producer.enqueueEmail({
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
        otp: "482910",
      } as unknown as TransactionalEmailJobPayload),
    ).rejects.toThrow(/Forbidden sensitive field 'otp'/);
    expect(mockQueue.add).not.toHaveBeenCalled();

    connectionService.isEnabled.mockReturnValue(false);
    await expect(
      producer.enqueueEmail({
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
      }),
    ).rejects.toThrow(/Email queue is disabled/);
    expect(mockQueue.add).not.toHaveBeenCalled();
  });
});
