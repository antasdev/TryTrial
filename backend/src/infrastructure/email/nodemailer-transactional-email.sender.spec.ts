import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import type { BullmqConnectionService } from "../messaging/bullmq/bullmq-connection.service";
import { NodemailerTransactionalEmailSender } from "./nodemailer-transactional-email.sender";

interface MockTransporter {
  sendMail: jest.Mock<Promise<unknown>, [Record<string, unknown>]>;
  close: jest.Mock<void, []>;
}

jest.mock("nodemailer", () => ({
  __esModule: true,
  createTransport: jest.fn(),
}));

describe("NodemailerTransactionalEmailSender", () => {
  const mockedCreateTransport = jest.mocked(nodemailer.createTransport);
  let mockTransporter: MockTransporter;

  const createConfig = (
    overrides: Record<string, string | undefined> = {},
  ): ConfigService => {
    const values: Record<string, string | undefined> = {
      NODE_ENV: "development",
      SMTP_HOST: "smtp-relay.brevo.com",
      SMTP_PORT: "587",
      SMTP_USER: "smtp-user@example.com",
      SMTP_PASS: "smtp-secret-pass",
      EMAIL_FROM: "TryTrial <notifications@trytrial.app>",
      ...overrides,
    };

    return {
      get: jest.fn((key: string) => values[key]),
    } as unknown as ConfigService;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockTransporter = {
      sendMail: jest
        .fn<Promise<unknown>, [Record<string, unknown>]>()
        .mockResolvedValue({ messageId: "tx-msg-1" }),
      close: jest.fn<void, []>(),
    };
    mockedCreateTransport.mockReturnValue(
      mockTransporter as unknown as nodemailer.Transporter,
    );
  });

  it("reuses one Nodemailer transporter, renders templates safely, and closes on destroy", async () => {
    const bullmqConnection = {
      isEnabled: jest.fn(() => true),
    } as unknown as BullmqConnectionService;

    const sender = new NodemailerTransactionalEmailSender(
      createConfig(),
      bullmqConnection,
    );
    sender.onModuleInit();

    const result = await sender.sendTransactionalEmail({
      type: "ACCOUNT_VERIFIED",
      to: "player@example.com",
      displayName: "Rahul\r\nMenon",
    });

    expect(result).toEqual({ messageId: "tx-msg-1" });
    expect(mockedCreateTransport).toHaveBeenCalledTimes(1);
    expect(mockTransporter.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "TryTrial <notifications@trytrial.app>",
        to: "player@example.com",
        subject: "Your TryTrial account is verified",
        text: expect.stringContaining("Hello Rahul Menon,") as string,
      }),
    );

    await sender.sendTransactionalEmail({
      type: "TRIAL_APPLICATION_STATUS",
      to: "player@example.com",
      displayName: "Rahul Menon",
      trialTitle: "KFA U-19 Trials",
      clubName: "Kerala FA",
      decision: "SELECTED",
    });
    expect(mockedCreateTransport).toHaveBeenCalledTimes(1);
    expect(mockTransporter.sendMail).toHaveBeenCalledTimes(2);

    sender.onModuleDestroy();
    expect(mockTransporter.close).toHaveBeenCalledTimes(1);
  });

  it("skips eager SMTP initialization when BullMQ is disabled or in test mode", () => {
    const disabledBullmq = {
      isEnabled: jest.fn(() => false),
    } as unknown as BullmqConnectionService;

    const devDisabledSender = new NodemailerTransactionalEmailSender(
      createConfig({ SMTP_HOST: undefined }),
      disabledBullmq,
    );
    expect(() => devDisabledSender.onModuleInit()).not.toThrow();
    expect(mockedCreateTransport).not.toHaveBeenCalled();

    const testSender = new NodemailerTransactionalEmailSender(
      createConfig({ NODE_ENV: "test", SMTP_HOST: undefined }),
    );
    expect(() => testSender.onModuleInit()).not.toThrow();
  });

  it("propagates SMTP delivery failures so BullMQ can retry", async () => {
    mockTransporter.sendMail.mockRejectedValueOnce(new Error("SMTP ETIMEDOUT"));
    const sender = new NodemailerTransactionalEmailSender(createConfig());

    await expect(
      sender.sendTransactionalEmail({
        type: "CLUB_INVITATION",
        to: "player@example.com",
        displayName: "Arjun",
        clubName: "Thrissur FC",
        inviterName: "Coach",
      }),
    ).rejects.toThrow("SMTP ETIMEDOUT");
  });
});
