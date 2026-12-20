import type { TransactionalEmailJobPayload } from "../dto/queued-email.dto";

export const TRANSACTIONAL_EMAIL_SENDER = Symbol(
  "TRANSACTIONAL_EMAIL_SENDER",
);

export interface SendTransactionalEmailResult {
  messageId?: string;
}

export interface ITransactionalEmailSender {
  sendTransactionalEmail(
    payload: TransactionalEmailJobPayload,
  ): Promise<SendTransactionalEmailResult>;
}
