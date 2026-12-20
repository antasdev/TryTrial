import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import type { JobsOptions, Queue } from "bullmq";
import {
  parseTransactionalEmailJobPayload,
  type TransactionalEmailJobPayload,
} from "../../../application/dto/queued-email.dto";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../../application/interfaces/app-logger.interface";
import {
  type EnqueuedEmailJobResult,
  type EnqueueEmailJobOptions,
  type IEmailQueue,
} from "../../../application/interfaces/email-queue.interface";
import { BullmqConnectionService } from "./bullmq-connection.service";
import { EMAIL_QUEUE_NAME } from "./queues.constants";

export const EMAIL_QUEUE_DEFAULT_ATTEMPTS = 5;
export const EMAIL_QUEUE_BACKOFF_DELAY_MS = 5_000;

export const EMAIL_QUEUE_JOB_OPTIONS: JobsOptions = {
  attempts: EMAIL_QUEUE_DEFAULT_ATTEMPTS,
  backoff: {
    type: "exponential",
    delay: EMAIL_QUEUE_BACKOFF_DELAY_MS,
  },
  removeOnComplete: {
    age: 86_400,
    count: 1_000,
  },
  removeOnFail: {
    age: 604_800,
    count: 2_000,
  },
};

function sanitizeIdempotencyKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 180 || trimmed.includes(":")) {
    throw new Error(
      "Email job idempotencyKey must be 1-180 non-empty characters without ':'.",
    );
  }
  return trimmed;
}

/**
 * BullMQ producer adapter implementing `IEmailQueue` for asynchronous
 * non-authentication transactional emails.
 */
@Injectable()
export class BullmqEmailQueue implements IEmailQueue, OnModuleInit {
  constructor(
    @InjectQueue(EMAIL_QUEUE_NAME)
    private readonly emailQueue: Queue<TransactionalEmailJobPayload>,
    private readonly connectionService: BullmqConnectionService,
    @Inject(APP_LOGGER) private readonly logger: IAppLogger,
  ) {}

  onModuleInit(): void {
    this.connectionService.attachErrorLogger(this.emailQueue, EMAIL_QUEUE_NAME);
  }

  async enqueueEmail(
    payload: TransactionalEmailJobPayload,
    options?: EnqueueEmailJobOptions,
  ): Promise<EnqueuedEmailJobResult> {
    if (!this.connectionService.isEnabled()) {
      throw new Error(
        "Email queue is disabled because BullMQ Redis configuration is not active.",
      );
    }

    const validatedPayload = parseTransactionalEmailJobPayload(payload);
    const jobId =
      options?.idempotencyKey !== undefined
        ? sanitizeIdempotencyKey(options.idempotencyKey)
        : undefined;
    const delay =
      options?.delayMs !== undefined && options.delayMs > 0
        ? Math.floor(options.delayMs)
        : undefined;

    const job = await this.emailQueue.add(
      validatedPayload.type,
      validatedPayload,
      {
        ...EMAIL_QUEUE_JOB_OPTIONS,
        ...(jobId !== undefined ? { jobId } : {}),
        ...(delay !== undefined ? { delay } : {}),
      },
    );

    const assignedJobId = String(job.id ?? jobId ?? "");
    this.logger.info("Enqueued transactional email job", {
      queue: EMAIL_QUEUE_NAME,
      jobId: assignedJobId,
      type: validatedPayload.type,
    });

    return {
      jobId: assignedJobId,
      queueName: EMAIL_QUEUE_NAME,
    };
  }
}
