import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import { NodemailerEmailSender } from "./nodemailer-email.sender";

interface MockTransporter {
  sendMail: jest.Mock<Promise<unknown>, [Record<string, unknown>]>;
  close: jest.Mock<void, []>;
}

const createMockTransporter = (): MockTransporter => ({
  sendMail: jest.fn<Promise<unknown>, [Record<string, unknown>]>(),
  close: jest.fn<void, []>(),
});

jest.mock("nodemailer", () => ({
  __esModule: true,
  createTransport: jest.fn(),
}));

describe("NodemailerEmailSender", () => {
  const mockedCreateTransport = jest.mocked(nodemailer.createTransport);
  let mockTransporter: MockTransporter;

  const createConfig = (
    overrides: Record<string, string | undefined> = {},
  ): ConfigService => {
    const values: Record<string, string | undefined> = {
      NODE_ENV: "development",
      SMTP_HOST: "smtp-relay.brevo.com",
      SMTP_PORT: "587",
      SMTP_USER: "brevo-user@example.com",
      SMTP_PASS: "super-secret-smtp-key",
      EMAIL_FROM: "TryTrial <verified@trytrial.app>",
      ...overrides,
    };

    return {
      get: jest.fn((key: string) => values[key]),
    } as unknown as ConfigService;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockTransporter = createMockTransporter();
    mockTransporter.sendMail.mockResolvedValue({ messageId: "msg-1" });
    mockedCreateTransport.mockReturnValue(
      mockTransporter as unknown as nodemailer.Transporter,
    );
  });

  it("initializes transporter with bounded timeouts and reuses it across emails", async () => {
    const sender = new NodemailerEmailSender(createConfig());

    sender.onModuleInit();

    await sender.sendRegistrationOtp({
      email: "player1@example.com",
      displayName: "Rahul Menon",
      otp: "482910",
      expiresInMinutes: 10,
    });
    await sender.sendRegistrationOtp({
      email: "player2@example.com",
      displayName: "Arjun Nair",
      otp: "194827",
      expiresInMinutes: 10,
    });

    expect(mockedCreateTransport).toHaveBeenCalledTimes(1);
    expect(mockedCreateTransport).toHaveBeenCalledWith({
      host: "smtp-relay.brevo.com",
      port: 587,
      secure: false,
      auth: {
        user: "brevo-user@example.com",
        pass: "super-secret-smtp-key",
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    expect(mockTransporter.sendMail).toHaveBeenCalledTimes(2);
    expect(mockTransporter.sendMail).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        from: "TryTrial <verified@trytrial.app>",
        to: "player1@example.com",
        subject: "Verify your TryTrial email address",
      }),
    );

    sender.onModuleDestroy();
    expect(mockTransporter.close).toHaveBeenCalledTimes(1);
  });

  it("uses secure=true when SMTP_PORT is 465", () => {
    const sender = new NodemailerEmailSender(
      createConfig({ SMTP_PORT: "465" }),
    );

    sender.onModuleInit();

    expect(mockedCreateTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        port: 465,
        secure: true,
      }),
    );
  });

  it("allows startup without SMTP config in test mode", () => {
    const sender = new NodemailerEmailSender(
      createConfig({
        NODE_ENV: "test",
        SMTP_HOST: undefined,
        SMTP_PORT: undefined,
        SMTP_USER: undefined,
        SMTP_PASS: undefined,
        EMAIL_FROM: undefined,
      }),
    );

    expect(() => sender.onModuleInit()).not.toThrow();
    expect(mockedCreateTransport).not.toHaveBeenCalled();
  });

  it("throws when SMTP_HOST is missing outside test mode", () => {
    const sender = new NodemailerEmailSender(
      createConfig({ SMTP_HOST: undefined }),
    );

    expect(() => sender.onModuleInit()).toThrow(
      "SMTP_HOST environment variable is required.",
    );
  });

  it.each(["", "abc", "0", "65536", "587abc", "-5"])(
    "throws when SMTP_PORT is invalid (%s)",
    (invalidPort) => {
      const sender = new NodemailerEmailSender(
        createConfig({ SMTP_PORT: invalidPort }),
      );

      expect(() => sender.onModuleInit()).toThrow(
        "SMTP_PORT must be a valid integer between 1 and 65535.",
      );
    },
  );

  it("throws when SMTP_USER and SMTP_PASS are not paired together", () => {
    const missingPassSender = new NodemailerEmailSender(
      createConfig({ SMTP_PASS: "" }),
    );
    const missingUserSender = new NodemailerEmailSender(
      createConfig({ SMTP_USER: undefined }),
    );

    expect(() => missingPassSender.onModuleInit()).toThrow(
      "SMTP_USER and SMTP_PASS must both be configured together.",
    );
    expect(() => missingUserSender.onModuleInit()).toThrow(
      "SMTP_USER and SMTP_PASS must both be configured together.",
    );
  });

  it.each(["", "invalid-email", "TryTrial <bad-email>"])(
    "throws when EMAIL_FROM is missing or malformed (%s)",
    (invalidFrom) => {
      const sender = new NodemailerEmailSender(
        createConfig({ EMAIL_FROM: invalidFrom }),
      );

      expect(() => sender.onModuleInit()).toThrow(
        "EMAIL_FROM environment variable must be a valid email address.",
      );
    },
  );

  it("rejects placeholder EMAIL_FROM outside test mode", () => {
    const prodPlaceholder = new NodemailerEmailSender(
      createConfig({
        NODE_ENV: "development",
        EMAIL_FROM: "no-reply@trytrial.local",
      }),
    );
    const testPlaceholder = new NodemailerEmailSender(
      createConfig({
        NODE_ENV: "test",
        EMAIL_FROM: "no-reply@trytrial.local",
      }),
    );

    expect(() => prodPlaceholder.onModuleInit()).toThrow(
      "EMAIL_FROM placeholder address is not allowed outside test mode.",
    );
    expect(() => testPlaceholder.onModuleInit()).not.toThrow();
  });

  it("propagates SMTP send failures without exposing credentials or OTPs in config errors", async () => {
    const smtpTimeoutError = Object.assign(new Error("Connection timeout"), {
      code: "ETIMEDOUT",
    });
    mockTransporter.sendMail.mockRejectedValueOnce(smtpTimeoutError);

    const sender = new NodemailerEmailSender(createConfig());

    await expect(
      sender.sendRegistrationOtp({
        email: "player@example.com",
        displayName: "Rahul\nMenon",
        otp: "482910",
        expiresInMinutes: 10,
      }),
    ).rejects.toBe(smtpTimeoutError);

    expect(mockTransporter.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining("Hello Rahul Menon,") as string,
      }),
    );
  });

  it("prints plaintext OTP to stdout only in development (including when SMTP fails), never in production, test, or undefined", async () => {
    const stdoutSpy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    try {
      const devSender = new NodemailerEmailSender(
        createConfig({ NODE_ENV: "development" }),
      );
      mockTransporter.sendMail.mockRejectedValueOnce(new Error("Offline SMTP"));

      await expect(
        devSender.sendRegistrationOtp({
          email: "dev@example.com",
          displayName: "Dev User",
          otp: "739204",
          expiresInMinutes: 10,
        }),
      ).rejects.toThrow("Offline SMTP");

      expect(stdoutSpy).toHaveBeenCalledTimes(1);
      const printed = String(stdoutSpy.mock.calls[0]?.[0] ?? "");
      expect(printed).toContain("[DEV OTP]");
      expect(printed).toContain("email=dev@example.com");
      expect(printed).toContain("otp=739204");
      expect(printed).not.toContain("super-secret-smtp-key");

      stdoutSpy.mockClear();

      for (const envName of ["production", "test", undefined] as const) {
        const nonDevSender = new NodemailerEmailSender(
          createConfig({ NODE_ENV: envName }),
        );
        await nonDevSender.sendRegistrationOtp({
          email: "prod@example.com",
          displayName: "Prod User",
          otp: "849102",
          expiresInMinutes: 10,
        });
      }

      expect(stdoutSpy).not.toHaveBeenCalled();
    } finally {
      stdoutSpy.mockRestore();
    }
  });

  it("sends password reset link without ever writing token or reset URL to stdout", async () => {
    const stdoutSpy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    try {
      const sender = new NodemailerEmailSender(
        createConfig({ NODE_ENV: "development" }),
      );

      await sender.sendPasswordReset({
        email: "player@example.com",
        displayName: "Rahul\r\nMenon",
        resetUrl:
          "https://app.trytrial.test/reset-password?token=secret-token-123",
        expiresInMinutes: 15,
      });

      expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
      expect(mockTransporter.sendMail).toHaveBeenCalledWith({
        from: "TryTrial <verified@trytrial.app>",
        to: "player@example.com",
        subject: "Reset your TryTrial password",
        text: "Hello Rahul Menon,\n\nWe received a request to reset your TryTrial password.\nUse the link below within 15 minutes to set a new password:\nhttps://app.trytrial.test/reset-password?token=secret-token-123\n\nIf you did not request a password reset, you can safely ignore this email.",
      });
      expect(stdoutSpy).not.toHaveBeenCalled();
    } finally {
      stdoutSpy.mockRestore();
    }
  });
});
