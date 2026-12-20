import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_LOGGER } from "../../application/interfaces/app-logger.interface";
import { EMAIL_QUEUE } from "../../application/interfaces/email-queue.interface";
import { TRANSACTIONAL_EMAIL_SENDER } from "../../application/interfaces/transactional-email-sender.interface";
import { NodemailerTransactionalEmailSender } from "../../infrastructure/email/nodemailer-transactional-email.sender";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { BullmqEmailQueue } from "../../infrastructure/messaging/bullmq/bullmq-email.queue";
import { EmailQueueProcessor } from "../../infrastructure/messaging/bullmq/processors/email-queue.processor";
import { EMAIL_QUEUE_NAME } from "../../infrastructure/messaging/bullmq/queues.constants";
import { QueuesModule } from "../queues/queues.module";

@Module({
  imports: [ConfigModule, QueuesModule.registerQueue({ name: EMAIL_QUEUE_NAME })],
  providers: [
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    NodemailerTransactionalEmailSender,
    {
      provide: TRANSACTIONAL_EMAIL_SENDER,
      useExisting: NodemailerTransactionalEmailSender,
    },
    BullmqEmailQueue,
    {
      provide: EMAIL_QUEUE,
      useExisting: BullmqEmailQueue,
    },
    EmailQueueProcessor,
  ],
  exports: [EMAIL_QUEUE, BullmqEmailQueue],
})
export class NotificationsModule {}
