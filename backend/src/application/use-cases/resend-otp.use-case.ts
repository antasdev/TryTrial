import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountInactiveException,
  AccountSuspendedException,
  OtpDeliveryUnavailableException,
  OtpResendCooldownException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { ResendOtpCommand, ResendOtpResult } from "../dto/resend-otp.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";

const OTP_TTL_SECONDS = 600;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const MAX_RESENDS_PER_HOUR = 5;
const HOURLY_WINDOW_SECONDS = 3600;

/**
 * Coordinates Week 1 email OTP resend with anti-enumeration behavior,
 * atomic Redis cooldown/hourly-quota enforcement, and issuance-specific rollback.
 */
export class ResendOtpUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly otpService: IOtpService,
    private readonly verificationStore: IVerificationStore,
    private readonly emailSender: IEmailSender,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: ResendOtpCommand): Promise<ResendOtpResult> {
    const email = command.email.trim().toLowerCase();

    const user = await this.userRepository.findForVerificationByEmail(email);
    if (!user) {
      return {
        otpSent: true,
        otpExpiresInSeconds: OTP_TTL_SECONDS,
        resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      };
    }

    this.assertPendingStatus(user.status);

    const otp = this.otpService.generateOtp();
    const otpHash = this.otpService.hashOtp(otp);
    const issuanceId = this.otpService.generateOpaqueToken();

    const issueOutcome = await this.verificationStore.issueResendOtp({
      userId: user.userId,
      otpHash,
      issuanceId,
      otpTtlSeconds: OTP_TTL_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      maxAttempts: MAX_OTP_ATTEMPTS,
      maxResendsPerHour: MAX_RESENDS_PER_HOUR,
      hourlyWindowSeconds: HOURLY_WINDOW_SECONDS,
    });

    switch (issueOutcome.status) {
      case "COOLDOWN_ACTIVE":
        throw new OtpResendCooldownException(
          "Please wait before requesting another verification OTP.",
          issueOutcome.retryAfterSeconds,
        );
      case "HOURLY_LIMIT_EXCEEDED":
        throw new OtpResendCooldownException(
          "Maximum hourly OTP resend requests exceeded. Please try again later.",
          issueOutcome.retryAfterSeconds,
        );
      case "IN_PROGRESS":
      case "CONSUMED": {
        const latestUser =
          await this.userRepository.findForVerificationByEmail(email);
        if (latestUser) {
          this.assertPendingStatus(latestUser.status);
        }
        throw new OtpResendCooldownException(
          "Email verification is currently in progress. Please try again shortly.",
        );
      }
      case "ISSUED":
        break;
    }

    try {
      await this.emailSender.sendRegistrationOtp({
        email: user.email,
        displayName: user.displayName ?? "Player",
        otp,
        expiresInMinutes: OTP_TTL_SECONDS / 60,
      });
    } catch (error) {
      this.logger.warn("OTP resend email delivery failed", {
        userId: user.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });

      try {
        await this.verificationStore.rollbackResendOtp(
          user.userId,
          otpHash,
          issuanceId,
        );
      } catch (rollbackError) {
        this.logger.warn(
          "Failed to roll back Redis resend state after email delivery failure",
          {
            userId: user.userId,
            errorName:
              rollbackError instanceof Error
                ? rollbackError.name
                : "UnknownError",
          },
        );
      }

      throw new OtpDeliveryUnavailableException();
    }

    return {
      otpSent: true,
      otpExpiresInSeconds: OTP_TTL_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
    };
  }

  private assertPendingStatus(status: AccountStatus): void {
    switch (status) {
      case AccountStatus.ACTIVE:
        throw new AccountAlreadyVerifiedException();
      case AccountStatus.BLOCKED:
        throw new AccountSuspendedException();
      case AccountStatus.INACTIVE:
        throw new AccountInactiveException();
      case AccountStatus.PENDING_VERIFICATION:
        return;
    }
  }
}
