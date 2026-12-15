import { AccountStatus } from "../../domain/enums/account-status.enum";
import { PasswordResetCooldownException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  ForgotPasswordCommand,
  ForgotPasswordResult,
} from "../dto/forgot-password.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordResetStore } from "../interfaces/password-reset-store.interface";

const DEFAULT_RESET_TTL_SECONDS = 900; // 15 minutes
const DEFAULT_COOLDOWN_SECONDS = 60;
const MAX_RESETS_PER_HOUR = 5;
const HOURLY_WINDOW_SECONDS = 3600;
const MAX_EMAIL_SEND_ATTEMPTS = 2;

const GENERIC_FORGOT_PASSWORD_MESSAGE =
  "If an account with that email exists, password reset instructions have been sent.";

export interface ForgotPasswordOptions {
  frontendOrigin?: string;
  resetTtlSeconds?: number;
  cooldownSeconds?: number;
}

/**
 * Coordinates anti-enumeration forgot-password requests, Redis-backed
 * email-hash cooldown/quota enforcement, opaque token issuance, and retryable
 * email delivery outside PostgreSQL transactions.
 */
export class ForgotPasswordUseCase {
  private readonly frontendBaseUrl: string;
  private readonly resetTtlSeconds: number;
  private readonly cooldownSeconds: number;

  constructor(
    private readonly userRepository: IUserRepository,
    private readonly otpService: IOtpService,
    private readonly passwordResetStore: IPasswordResetStore,
    private readonly emailSender: IEmailSender,
    private readonly logger: IAppLogger,
    options?: ForgotPasswordOptions,
  ) {
    this.frontendBaseUrl = this.resolveFrontendBaseUrl(options?.frontendOrigin);
    this.resetTtlSeconds =
      options?.resetTtlSeconds && options.resetTtlSeconds > 0
        ? options.resetTtlSeconds
        : DEFAULT_RESET_TTL_SECONDS;
    this.cooldownSeconds =
      options?.cooldownSeconds && options.cooldownSeconds >= 0
        ? options.cooldownSeconds
        : DEFAULT_COOLDOWN_SECONDS;
  }

  async execute(command: ForgotPasswordCommand): Promise<ForgotPasswordResult> {
    const email = command.email.trim().toLowerCase();
    const emailHash = this.otpService.hashToken(email);

    const cooldownOutcome =
      await this.passwordResetStore.checkAndRecordCooldown({
        emailHash,
        cooldownSeconds: this.cooldownSeconds,
        maxRequestsPerHour: MAX_RESETS_PER_HOUR,
        hourlyWindowSeconds: HOURLY_WINDOW_SECONDS,
      });

    switch (cooldownOutcome.status) {
      case "COOLDOWN_ACTIVE":
        throw new PasswordResetCooldownException(
          "Please wait before requesting another password reset email.",
          cooldownOutcome.retryAfterSeconds,
        );
      case "HOURLY_LIMIT_EXCEEDED":
        throw new PasswordResetCooldownException(
          "Maximum hourly password reset requests exceeded. Please try again later.",
          cooldownOutcome.retryAfterSeconds,
        );
      case "ALLOWED":
        break;
    }

    const rawToken = this.otpService.generateOpaqueToken();
    const tokenHash = this.otpService.hashToken(rawToken);

    const user = await this.userRepository.findForPasswordResetByEmail(email);
    if (
      !user ||
      user.status !== AccountStatus.ACTIVE ||
      user.emailVerifiedAt === null
    ) {
      return this.buildGenericResponse();
    }

    try {
      await this.passwordResetStore.issueResetToken({
        userId: user.userId,
        emailHash,
        tokenHash,
        ttlSeconds: this.resetTtlSeconds,
      });
    } catch (error) {
      this.logger.error(
        "Failed to persist password reset token in Redis for eligible user",
        {
          userId: user.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      return this.buildGenericResponse();
    }

    const resetUrl = `${this.frontendBaseUrl}/reset-password#token=${encodeURIComponent(rawToken)}`;
    const sent = await this.sendResetEmailWithRetry({
      userId: user.userId,
      email: user.email,
      displayName: user.displayName ?? "Player",
      resetUrl,
      expiresInMinutes: Math.max(1, Math.round(this.resetTtlSeconds / 60)),
    });

    if (!sent) {
      await this.safeRollbackIssuedToken(tokenHash, user.userId, emailHash);
    }

    // Always return identical public response regardless of SMTP outcome
    return this.buildGenericResponse();
  }

  private async sendResetEmailWithRetry(input: {
    userId: string;
    email: string;
    displayName: string;
    resetUrl: string;
    expiresInMinutes: number;
  }): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_EMAIL_SEND_ATTEMPTS; attempt += 1) {
      try {
        await this.emailSender.sendPasswordReset({
          email: input.email,
          displayName: input.displayName,
          resetUrl: input.resetUrl,
          expiresInMinutes: input.expiresInMinutes,
        });
        return true;
      } catch (error) {
        this.logger.warn("Password reset email delivery attempt failed", {
          userId: input.userId,
          attempt,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }

    return false;
  }

  private async safeRollbackIssuedToken(
    tokenHash: string,
    userId: string,
    emailHash: string,
  ): Promise<void> {
    try {
      await this.passwordResetStore.rollbackIssuedToken(
        tokenHash,
        userId,
        emailHash,
      );
    } catch (rollbackError) {
      this.logger.warn(
        "Failed to roll back password reset token state after email delivery failure",
        {
          userId,
          errorName:
            rollbackError instanceof Error
              ? rollbackError.name
              : "UnknownError",
        },
      );
    }
  }

  private buildGenericResponse(): ForgotPasswordResult {
    return {
      requested: true,
      message: GENERIC_FORGOT_PASSWORD_MESSAGE,
    };
  }

  private resolveFrontendBaseUrl(rawOrigins?: string): string {
    if (rawOrigins) {
      for (const part of rawOrigins.split(",")) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        try {
          const parsed = new URL(trimmed);
          if (parsed.origin && parsed.origin !== "null") {
            return parsed.origin;
          }
        } catch {
          // Ignore malformed entries
        }
      }
    }
    return "http://localhost:5173";
  }
}
