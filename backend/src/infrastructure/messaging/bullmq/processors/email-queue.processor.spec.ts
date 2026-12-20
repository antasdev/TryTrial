import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { UnrecoverableError, type Job } from "bullmq";
import type { TransactionalEmailJobPayload } from "../../../../application/dto/queued-email.dto";
import type { IAppLogger } from "../../../../application/interfaces/app-logger.interface";
import { EMAIL_QUEUE } from "../../../../application/interfaces/email-queue.interface";
import { type ITransactionalEmailSender } from "../../../../application/interfaces/transactional-email-sender.interface";
import { NotificationsModule } from "../../../../modules/notifications/notifications.module";
import { QueuesModule } from "../../../../modules/queues/queues.module";
import { BullmqEmailQueue } from "../bullmq-email.queue";
import {
  EmailQueueProcessor,
  type EmailJobProcessResult,
} from "./email-queue.processor";

describe("EmailQueueProcessor", () => {
  let emailSender: jest.Mocked<ITransactionalEmailSender>;
  let logger: jest.Mocked<IAppLogger>;
  let processor: EmailQueueProcessor;

  beforeEach(() => {
    emailSender = {
      sendTransactionalEmail: jest
        .fn()
        .mockResolvedValue({ messageId: "smtp-msg-99" }),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    processor = new EmailQueueProcessor(emailSender, logger);
  });

  it("validates payload and delivers email via ITransactionalEmailSender", async () => {
    const fakeJob = {
      id: "job-1",
      name: "ACCOUNT_VERIFIED",
      attemptsMade: 0,
      data: {
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul Menon",
      },
    } as unknown as Job<TransactionalEmailJobPayload, EmailJobProcessResult>;

    const result = await processor.process(fakeJob);

    expect(result).toEqual({
      delivered: true,
      type: "ACCOUNT_VERIFIED",
      messageId: "smtp-msg-99",
    });
    expect(emailSender.sendTransactionalEmail).toHaveBeenCalledWith({
      type: "ACCOUNT_VERIFIED",
      to: "player@example.com",
      displayName: "Rahul Menon",
    });
  });

  it("throws UnrecoverableError on invalid or forbidden payloads without calling SMTP", async () => {
    const invalidJob = {
      id: "job-bad",
      name: "ACCOUNT_VERIFIED",
      attemptsMade: 0,
      data: {
        type: "ACCOUNT_VERIFIED",
        to: "player@example.com",
        displayName: "Rahul",
        otp: "123456",
      },
    } as unknown as Job<TransactionalEmailJobPayload, EmailJobProcessResult>;

    await expect(processor.process(invalidJob)).rejects.toThrow(
      UnrecoverableError,
    );
    expect(emailSender.sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("rethrows transient SMTP errors with redacted logging so BullMQ retries", async () => {
    emailSender.sendTransactionalEmail.mockRejectedValueOnce(
      new Error("SMTP relay rediss://user:secret@host timed out"),
    );
    const fakeJob = {
      id: "job-retry",
      name: "CLUB_INVITATION",
      attemptsMade: 1,
      data: {
        type: "CLUB_INVITATION",
        to: "player@example.com",
        displayName: "Arjun",
        clubName: "Kochi FC",
        inviterName: "Coach",
      },
    } as unknown as Job<TransactionalEmailJobPayload, EmailJobProcessResult>;

    await expect(processor.process(fakeJob)).rejects.toThrow("SMTP relay");
    expect(logger.warn).toHaveBeenCalledWith(
      "Transactional email delivery attempt failed",
      expect.objectContaining({
        queue: "email-queue",
        jobId: "job-retry",
        type: "CLUB_INVITATION",
        attempt: 2,
        message: expect.not.stringContaining("secret") as string,
      }),
    );
  });

  it("wires EMAIL_QUEUE and EmailQueueProcessor in NotificationsModule when BullMQ is disabled", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        QueuesModule.forRoot({ enabled: false }),
        NotificationsModule,
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const queueAdapter = moduleRef.get<BullmqEmailQueue>(EMAIL_QUEUE);
    const resolvedProcessor = moduleRef.get(EmailQueueProcessor);

    expect(queueAdapter).toBeInstanceOf(BullmqEmailQueue);
    expect(resolvedProcessor).toBeInstanceOf(EmailQueueProcessor);

    await app.close();
  });
});
