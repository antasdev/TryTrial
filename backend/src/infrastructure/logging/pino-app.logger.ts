import { Injectable } from "@nestjs/common";
import pino, { Logger } from "pino";
import { IAppLogger } from "../../application/interfaces/app-logger.interface";

@Injectable()
export class PinoAppLogger implements IAppLogger {
  private readonly logger: Logger;

  constructor() {
    this.logger = pino({
      level: process.env.NODE_ENV === "test" ? "silent" : "info",
      redact: {
        paths: [
          "password",
          "newPassword",
          "confirmPassword",
          "passwordHash",
          "*.passwordHash",
          "otp",
          "otpHash",
          "verificationToken",
          "erasureActionToken",
          "resetToken",
          "resetUrl",
          "token",
          "accessToken",
          "*.accessToken",
          "refreshToken",
          "*.refreshToken",
          "refreshTokenHash",
          "csrfToken",
          "jwtSecret",
          "smtpPass",
          "*.smtpPass",
          "redisUrl",
          "*.redisUrl",
          "authorization",
          "*.authorization",
          "cookie",
          "*.cookie",
          "uploadUrl",
          "*.uploadUrl",
          "uploadToken",
          "*.uploadToken",
          "fields",
          "*.fields",
          "Policy",
          "*.Policy",
          "X-Amz-Signature",
          "*.X-Amz-Signature",
          "awsSecretAccessKey",
          "*.awsSecretAccessKey",
          "storageSecretAccessKey",
          "*.storageSecretAccessKey",
          "*.password",
          "*.newPassword",
          "*.confirmPassword",
          "*.otp",
          "*.erasureActionToken",
          "*.*.erasureActionToken",
          "*.token",
          "*.resetToken",
          "*.resetUrl",
        ],
        censor: "[REDACTED]",
      },
    });
  }

  info(message: string, context?: Record<string, unknown>): void {
    this.logger.info(context ?? {}, message);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.logger.warn(context ?? {}, message);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.logger.error(context ?? {}, message);
  }
}
