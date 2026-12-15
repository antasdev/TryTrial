import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountInactiveException,
  AccountSuspendedException,
  OtpAttemptLimitExceededException,
  OtpInvalidOrExpiredException,
} from "../../domain/exceptions/domain.exception";
import type {
  ActivatePendingUserOutcome,
  IUserRepository,
} from "../../domain/repositories/user.repository.interface";
import type {
  VerifyEmailCommand,
  VerifyEmailResult,
} from "../dto/verify-email.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";

const VERIFICATION_LOCK_TTL_MS = 10_000;

/**
 * Coordinates Week 1 email OTP verification using atomic two-phase Redis
 * reservation + conditional PostgreSQL activation + durable OTP consumption.
 */
export class VerifyEmailUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly otpService: IOtpService,
    private readonly verificationStore: IVerificationStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: VerifyEmailCommand): Promise<VerifyEmailResult> {
    const email = command.email.trim().toLowerCase();
    const otp = command.otp.trim();

    const user = await this.userRepository.findForVerificationByEmail(email);
    if (!user) {
      throw new OtpInvalidOrExpiredException();
    }

    this.assertPendingStatus(user.status);

    const submittedOtpHash = this.otpService.hashOtp(otp);
    const lockToken = this.otpService.generateOpaqueToken();

    const reservationResult = await this.verificationStore.verifyAndReserveOtp({
      userId: user.userId,
      submittedOtpHash,
      lockToken,
      lockTtlMs: VERIFICATION_LOCK_TTL_MS,
    });

    switch (reservationResult) {
      case "MISSING":
      case "EXPIRED":
      case "CONSUMED":
      case "MISMATCH":
        throw new OtpInvalidOrExpiredException();
      case "ATTEMPT_LIMIT_REACHED":
      case "LIMIT_EXCEEDED":
        throw new OtpAttemptLimitExceededException();
      case "IN_PROGRESS": {
        const latestUser =
          await this.userRepository.findForVerificationByEmail(email);
        if (latestUser) {
          this.assertPendingStatus(latestUser.status);
        }
        throw new OtpInvalidOrExpiredException();
      }
      case "RESERVED":
        break;
    }

    let activationOutcome: ActivatePendingUserOutcome;
    try {
      activationOutcome = await this.userRepository.activatePendingUser(
        user.userId,
        new Date(),
      );
    } catch (error) {
      await this.safeReleaseReservation(user.userId, lockToken);
      this.logger.error(
        "Failed to activate user account in PostgreSQL during email verification",
        {
          userId: user.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (activationOutcome.status !== "ACTIVATED") {
      await this.safeReleaseReservation(user.userId, lockToken);
      this.throwForNonActivatedOutcome(activationOutcome.status);
    }

    try {
      await this.verificationStore.consumeVerifiedOtp(user.userId, lockToken);
    } catch (error) {
      this.logger.warn(
        "Account activated in PostgreSQL, but Redis OTP consumption failed; Redis TTL and ACTIVE status protect against replay",
        {
          userId: user.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
    }

    return {
      userId: activationOutcome.user.userId,
      status: activationOutcome.user.status,
      emailVerifiedAt: (
        activationOutcome.user.emailVerifiedAt ?? new Date()
      ).toISOString(),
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

  private throwForNonActivatedOutcome(
    status: Exclude<ActivatePendingUserOutcome["status"], "ACTIVATED">,
  ): never {
    switch (status) {
      case "ALREADY_ACTIVE":
        throw new AccountAlreadyVerifiedException();
      case "BLOCKED":
        throw new AccountSuspendedException();
      case "INACTIVE":
        throw new AccountInactiveException();
      case "NOT_FOUND":
        throw new OtpInvalidOrExpiredException();
    }
  }

  private async safeReleaseReservation(
    userId: string,
    lockToken: string,
  ): Promise<void> {
    try {
      await this.verificationStore.releaseOtpReservation(userId, lockToken);
    } catch (releaseError) {
      this.logger.warn(
        "Failed to release Redis OTP reservation lock after failed DB activation",
        {
          userId,
          errorName:
            releaseError instanceof Error ? releaseError.name : "UnknownError",
        },
      );
    }
  }
}
