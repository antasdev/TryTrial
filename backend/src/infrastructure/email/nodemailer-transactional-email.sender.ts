import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { TransactionalEmailJobPayload } from "../../application/dto/queued-email.dto";
import {
  ITransactionalEmailSender,
  SendTransactionalEmailResult,
} from "../../application/interfaces/transactional-email-sender.interface";
import { BullmqConnectionService } from "../messaging/bullmq/bullmq-connection.service";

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

export interface RenderedTransactionalEmail {
  subject: string;
  text: string;
}

export function renderTransactionalEmail(
  payload: TransactionalEmailJobPayload,
): RenderedTransactionalEmail {
  const safeDisplayName = payload.displayName.replace(/[\r\n]+/g, " ").trim();

  switch (payload.type) {
    case "ACCOUNT_VERIFIED":
      return {
        subject: "Your TryTrial account is verified",
        text: `Hello ${safeDisplayName},\n\nYour TryTrial email address has been verified and your account is now active.\n\nWelcome to TryTrial.`,
      };
    case "CLUB_INVITATION": {
      const safeClubName = payload.clubName.replace(/[\r\n]+/g, " ").trim();
      const safeInviterName = payload.inviterName
        .replace(/[\r\n]+/g, " ")
        .trim();
      const inviteLinkLine = payload.invitationUrl
        ? `\nAccept your invitation: ${payload.invitationUrl}\n`
        : "";
      return {
        subject: `Invitation to join ${safeClubName} on TryTrial`,
        text: `Hello ${safeDisplayName},\n\n${safeInviterName} invited you to join ${safeClubName} on TryTrial.${inviteLinkLine}\nIf you were not expecting this invitation, you can ignore this email.`,
      };
    }
    case "TRIAL_REGISTRATION_CONFIRMED": {
      const safeTrialTitle = payload.trialTitle.replace(/[\r\n]+/g, " ").trim();
      const safeClubName = payload.clubName.replace(/[\r\n]+/g, " ").trim();
      return {
        subject: `Trial registration confirmed: ${safeTrialTitle}`,
        text: `Hello ${safeDisplayName},\n\nYour registration for ${safeTrialTitle} hosted by ${safeClubName} (${payload.trialDateIso}) is confirmed.\n\nBest of luck at the trial.`,
      };
    }
    case "TRIAL_APPLICATION_STATUS": {
      const safeTrialTitle = payload.trialTitle.replace(/[\r\n]+/g, " ").trim();
      const safeClubName = payload.clubName.replace(/[\r\n]+/g, " ").trim();
      return {
        subject: `Update on your ${safeTrialTitle} application`,
        text: `Hello ${safeDisplayName},\n\n${safeClubName} has updated your application status for ${safeTrialTitle} to: ${payload.decision}.\n\nSign in to TryTrial for details.`,
      };
    }
  }
}

/**
 * Nodemailer SMTP adapter for asynchronous transactional emails dispatched by
 * BullMQ workers, isolated from synchronous authentication OTP/reset delivery.
 */
@Injectable()
export class NodemailerTransactionalEmailSender
  implements ITransactionalEmailSender, OnModuleInit, OnModuleDestroy
{
  #transporter: Transporter | null = null;
  #cachedFrom: string | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    private readonly bullmqConnectionService?: BullmqConnectionService,
  ) {}

  onModuleInit(): void {
    if (
      this.configService.get<string>("NODE_ENV") === "test" ||
      this.bullmqConnectionService?.isEnabled() === false
    ) {
      return;
    }

    this.#getOrCreateTransporter();
  }

  onModuleDestroy(): void {
    if (!this.#transporter) {
      return;
    }

    this.#transporter.close();
    this.#transporter = null;
    this.#cachedFrom = null;
  }

  async sendTransactionalEmail(
    payload: TransactionalEmailJobPayload,
  ): Promise<SendTransactionalEmailResult> {
    const { from, transporter } = this.#getOrCreateTransporter();
    const { subject, text } = renderTransactionalEmail(payload);

    const info: unknown = await transporter.sendMail({
      from,
      to: payload.to,
      subject,
      text,
    });

    if (
      typeof info === "object" &&
      info !== null &&
      "messageId" in info &&
      typeof info.messageId === "string"
    ) {
      return { messageId: info.messageId };
    }

    return {};
  }

  #getOrCreateTransporter(): { from: string; transporter: Transporter } {
    if (this.#transporter && this.#cachedFrom) {
      return { from: this.#cachedFrom, transporter: this.#transporter };
    }

    const config = this.#getValidatedConfig();
    this.#transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth,
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });
    this.#cachedFrom = config.from;

    return { from: this.#cachedFrom, transporter: this.#transporter };
  }

  #getValidatedConfig(): ValidatedSmtpConfig {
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
    const extractedAddress = this.#extractEmailAddress(from);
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

  #extractEmailAddress(fromValue?: string): string | null {
    if (!fromValue) {
      return null;
    }

    const angleMatch = /<([^<>]+)>/.exec(fromValue);
    return (angleMatch ? angleMatch[1] : fromValue).trim();
  }
}
