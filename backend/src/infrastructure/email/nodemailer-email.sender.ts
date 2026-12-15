import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import {
  IEmailSender,
  SendPasswordResetEmailInput,
  SendRegistrationOtpEmailInput,
} from "../../application/interfaces/email-sender.interface";

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;
const PLACEHOLDER_EMAIL_FROM = "no-reply@trytrial.local";
const SIMPLE_EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

interface ValidatedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
  from: string;
}

@Injectable()
export class NodemailerEmailSender
  implements IEmailSender, OnModuleInit, OnModuleDestroy
{
  private transporter: Transporter | null = null;
  private cachedFrom: string | null = null;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    if (this.configService.get<string>("NODE_ENV") === "test") {
      return;
    }

    this.getOrCreateTransporter();
  }

  onModuleDestroy(): void {
    if (!this.transporter) {
      return;
    }

    this.transporter.close();
    this.transporter = null;
    this.cachedFrom = null;
  }

  async sendRegistrationOtp(
    input: SendRegistrationOtpEmailInput,
  ): Promise<void> {
    this.printDevelopmentOtp(input.email, input.otp, input.expiresInMinutes);
    const { from, transporter } = this.getOrCreateTransporter();
    const safeDisplayName = input.displayName.replace(/[\r\n]+/g, " ").trim();

    await transporter.sendMail({
      from,
      to: input.email,
      subject: "Verify your TryTrial email address",
      text: `Hello ${safeDisplayName},\n\nYour TryTrial email verification OTP is: ${input.otp}\nIt expires in ${input.expiresInMinutes} minutes.\n\nIf you did not create an account, please ignore this email.`,
    });
  }

  async sendPasswordReset(input: SendPasswordResetEmailInput): Promise<void> {
    const { from, transporter } = this.getOrCreateTransporter();
    const safeDisplayName = input.displayName.replace(/[\r\n]+/g, " ").trim();

    await transporter.sendMail({
      from,
      to: input.email,
      subject: "Reset your TryTrial password",
      text: `Hello ${safeDisplayName},\n\nWe received a request to reset your TryTrial password.\nUse the link below within ${input.expiresInMinutes} minutes to set a new password:\n${input.resetUrl}\n\nIf you did not request a password reset, you can safely ignore this email.`,
    });
  }

  private printDevelopmentOtp(
    email: string,
    otp: string,
    expiresInMinutes: number,
  ): void {
    if (this.configService.get<string>("NODE_ENV") !== "development") {
      return;
    }

    process.stdout.write(
      `[DEV OTP] email=${email} otp=${otp} expiresIn=${expiresInMinutes}m\n`,
    );
  }

  private getOrCreateTransporter(): { from: string; transporter: Transporter } {
    if (this.transporter && this.cachedFrom) {
      return { from: this.cachedFrom, transporter: this.transporter };
    }

    const config = this.getValidatedConfig();
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth,
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
    this.cachedFrom = config.from;

    return { from: this.cachedFrom, transporter: this.transporter };
  }

  private getValidatedConfig(): ValidatedSmtpConfig {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    const host = this.configService.get<string>("SMTP_HOST")?.trim();
    if (!host) {
      throw new Error("SMTP_HOST environment variable is required.");
    }

    const portRaw = this.configService.get<string>("SMTP_PORT")?.trim();
    if (!portRaw || !/^\d+$/.test(portRaw)) {
      throw new Error("SMTP_PORT must be a valid integer between 1 and 65535.");
    }

    const port = Number.parseInt(portRaw, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("SMTP_PORT must be a valid integer between 1 and 65535.");
    }

    const user = this.configService.get<string>("SMTP_USER")?.trim();
    const pass = this.configService.get<string>("SMTP_PASS");
    const hasUser = Boolean(user);
    const hasPass = Boolean(pass && pass.trim().length > 0);
    if (hasUser !== hasPass) {
      throw new Error(
        "SMTP_USER and SMTP_PASS must both be configured together.",
      );
    }

    const from = this.configService.get<string>("EMAIL_FROM")?.trim();
    const extractedAddress = this.extractEmailAddress(from);
    if (
      !from ||
      !extractedAddress ||
      !SIMPLE_EMAIL_PATTERN.test(extractedAddress)
    ) {
      throw new Error(
        "EMAIL_FROM environment variable must be a valid email address.",
      );
    }

    if (
      nodeEnv !== "test" &&
      extractedAddress.toLowerCase() === PLACEHOLDER_EMAIL_FROM
    ) {
      throw new Error(
        "EMAIL_FROM placeholder address is not allowed outside test mode.",
      );
    }

    return {
      host,
      port,
      secure: port === 465,
      auth: user && pass ? { user, pass } : undefined,
      from,
    };
  }

  private extractEmailAddress(fromValue?: string): string | null {
    if (!fromValue) {
      return null;
    }

    const angleMatch = /<([^<>]+)>/.exec(fromValue);
    return (angleMatch ? angleMatch[1] : fromValue).trim();
  }
}
