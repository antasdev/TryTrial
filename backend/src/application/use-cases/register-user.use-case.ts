import {
  EmailAlreadyRegisteredException,
  UsernameTakenException,
  VerificationSetupUnavailableException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  RegisterUserCommand,
  RegisterUserResult,
} from "../dto/register-user.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IEmailSender } from "../interfaces/email-sender.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";

const OTP_TTL_SECONDS = 600;
const VERIFICATION_TOKEN_TTL_SECONDS = 600;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

/**
 * Coordinates Week 1 user registration, transactional persistence,
 * Redis-backed OTP/token creation, and out-of-transaction email dispatch.
 */
export class RegisterUserUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordHasher: IPasswordHasher,
    private readonly otpService: IOtpService,
    private readonly verificationStore: IVerificationStore,
    private readonly emailSender: IEmailSender,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: RegisterUserCommand): Promise<RegisterUserResult> {
    const email = command.email.trim().toLowerCase();
    const userName = command.userName.trim().toLowerCase();
    const displayName = command.displayName.trim();

    if (await this.userRepository.existsByEmail(email)) {
      throw new EmailAlreadyRegisteredException();
    }

    if (await this.userRepository.existsByUserName(userName)) {
      throw new UsernameTakenException();
    }

    const passwordHash = await this.passwordHasher.hash(command.password);

    const createdUser = await this.userRepository.createPendingUserWithProfile({
      email,
      passwordHash,
      userName,
      displayName,
    });

    const otp = this.otpService.generateOtp();
    const verificationToken = this.otpService.generateOpaqueToken();
    const otpHash = this.otpService.hashOtp(otp);
    const verificationTokenHash = this.otpService.hashToken(verificationToken);

    try {
      await this.verificationStore.storePendingVerification({
        userId: createdUser.userId,
        otpHash,
        verificationTokenHash,
        otpTtlSeconds: OTP_TTL_SECONDS,
        resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
        maxAttempts: MAX_OTP_ATTEMPTS,
      });
    } catch (error) {
      this.logger.error(
        "Failed to store registration OTP state in Redis after user creation",
        {
          userId: createdUser.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw new VerificationSetupUnavailableException();
    }

    let otpSent = true;
    let resendCooldownSeconds = RESEND_COOLDOWN_SECONDS;

    try {
      await this.emailSender.sendRegistrationOtp({
        email: createdUser.email,
        displayName: createdUser.displayName,
        otp,
        expiresInMinutes: OTP_TTL_SECONDS / 60,
      });
    } catch (error) {
      otpSent = false;

      this.logger.warn(
        "Synchronous OTP email delivery failed after user registration",
        {
          userId: createdUser.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );

      try {
        await this.verificationStore.clearResendCooldown(createdUser.userId);
        resendCooldownSeconds = 0;
      } catch (cooldownError) {
        resendCooldownSeconds = RESEND_COOLDOWN_SECONDS;
        this.logger.warn(
          "Failed to clear OTP resend cooldown after email delivery failure",
          {
            userId: createdUser.userId,
            errorName:
              cooldownError instanceof Error
                ? cooldownError.name
                : "UnknownError",
          },
        );
      }
    }

    return {
      userId: createdUser.userId,
      email: createdUser.email,
      role: createdUser.role,
      status: createdUser.status,
      verificationToken,
      verificationTokenExpiresInSeconds: VERIFICATION_TOKEN_TTL_SECONDS,
      otpSent,
      otpExpiresInSeconds: OTP_TTL_SECONDS,
      resendCooldownSeconds,
    };
  }
}
