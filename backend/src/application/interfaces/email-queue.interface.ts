import type { TransactionalEmailJobPayload } from "../dto/queued-email.dto";

export const EMAIL_QUEUE = Symbol("EMAIL_QUEUE");

export interface EnqueueEmailJobOptions {
  /**
   * Optional deterministic business key used as BullMQ `jobId` to deduplicate
   * duplicate submissions for the same event. Omit when duplicate suppression
   * is not desired.
   */
  idempotencyKey?: string;
  delayMs?: number;
}

export interface EnqueuedEmailJobResult {
  jobId: string;
  queueName: string;
}

export interface IEmailQueue {
  enqueueEmail(
    payload: TransactionalEmailJobPayload,
    options?: EnqueueEmailJobOptions,
  ): Promise<EnqueuedEmailJobResult>;
}
