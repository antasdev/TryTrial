import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, OnApplicationBootstrap, Optional } from "@nestjs/common";
import { UnrecoverableError, type Job } from "bullmq";
import {
  safeParseTransactionalEmailJobPayload,
  type TransactionalEmailJobPayload,
} from "../../../../application/dto/queued-email.dto";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../../../application/interfaces/app-logger.interface";
import {
  TRANSACTIONAL_EMAIL_SENDER,
  type ITransactionalEmailSender,
} from "../../../../application/interfaces/transactional-email-sender.interface";
import { BullmqConnectionService } from "../bullmq-connection.service";
import { sanitizeBullmqErrorMessage } from "../bullmq-redis-config";
import { EMAIL_QUEUE_NAME } from "../queues.constants";

export interface EmailJobProcessResult {
  delivered: true;
  type: TransactionalEmailJobPayload["type"];
  messageId?: string;
}

/**
 * Thin BullMQ worker processor that validates queued payloads and delegates
 * email delivery to `ITransactionalEmailSender`.
 */
@Processor(EMAIL_QUEUE_NAME, { concurrency: 5 })
export class EmailQueueProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  constructor(
    @Inject(TRANSACTIONAL_EMAIL_SENDER)
    private readonly emailSender: ITransactionalEmailSender,
    @Inject(APP_LOGGER) private readonly logger: IAppLogger,
    @Optional()
    private readonly connectionService?: BullmqConnectionService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    const worker = this.getOptionalWorker();
    if (!worker || !this.connectionService) {
      return;
    }

    this.connectionService.attachErrorLogger(
      worker,
      `${EMAIL_QUEUE_NAME}:worker`,
    );
  }

  async process(
    job: Job<TransactionalEmailJobPayload, EmailJobProcessResult>,
  ): Promise<EmailJobProcessResult> {
    const parsed = safeParseTransactionalEmailJobPayload(job.data);
    if (!parsed.success || !parsed.data) {
      this.logger.warn("Rejected invalid transactional email job payload", {
        queue: EMAIL_QUEUE_NAME,
        jobId: String(job.id ?? ""),
        jobName: job.name,
      });
      throw new UnrecoverableError("Invalid transactional email job payload.");
    }

    const payload = parsed.data;
    try {
      const result = await this.emailSender.sendTransactionalEmail(payload);
      this.logger.info("Processed transactional email job", {
        queue: EMAIL_QUEUE_NAME,
        jobId: String(job.id ?? ""),
        type: payload.type,
        ...(result.messageId ? { messageId: result.messageId } : {}),
      });

      return {
        delivered: true,
        type: payload.type,
        ...(result.messageId ? { messageId: result.messageId } : {}),
      };
    } catch (error) {
      const { errorName, message } = sanitizeBullmqErrorMessage(error);
      this.logger.warn("Transactional email delivery attempt failed", {
        queue: EMAIL_QUEUE_NAME,
        jobId: String(job.id ?? ""),
        type: payload.type,
        attempt: job.attemptsMade + 1,
        errorName,
        message,
      });
      throw error;
    }
  }

  private getOptionalWorker() {
    try {
      return this.worker;
    } catch {
      return undefined;
    }
  }
}
