import { AccountStatus } from "../../domain/enums/account-status.enum";
import { VerificationTokenInvalidException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  VerificationStatusCommand,
  VerificationStatusResult,
} from "../dto/verification-status.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/;

/**
 * Resolves a verification-status token without consuming it before PostgreSQL
 * lookup, then atomically consumes the single-use token before returning status.
 */
export class VerificationStatusUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly otpService: IOtpService,
    private readonly verificationStore: IVerificationStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: VerificationStatusCommand,
  ): Promise<VerificationStatusResult> {
    const rawToken =
      typeof command.verificationToken === "string"
        ? command.verificationToken.trim()
        : "";

    if (!OPAQUE_TOKEN_PATTERN.test(rawToken)) {
      throw new VerificationTokenInvalidException();
    }

    const tokenHash = this.otpService.hashToken(rawToken);
    const resolved =
      await this.verificationStore.getVerificationStatusToken(tokenHash);

    if (!resolved) {
      throw new VerificationTokenInvalidException();
    }

    const user = await this.userRepository.findForVerificationById(
      resolved.userId,
    );
    if (!user) {
      this.logger.warn(
        "Verification token resolved userId missing from PostgreSQL",
        {
          userId: resolved.userId,
        },
      );
      throw new VerificationTokenInvalidException();
    }

    const consumed =
      await this.verificationStore.consumeVerificationStatusToken(tokenHash);
    if (!consumed) {
      throw new VerificationTokenInvalidException();
    }

    const isPending = user.status === AccountStatus.PENDING_VERIFICATION;
    const isVerified = user.emailVerifiedAt !== null;
    const resendAvailableAt =
      isPending &&
      resolved.resendCooldownUntilMs !== null &&
      resolved.resendCooldownUntilMs > Date.now()
        ? new Date(resolved.resendCooldownUntilMs).toISOString()
        : null;

    return {
      status: user.status,
      isVerified,
      emailVerifiedAt: user.emailVerifiedAt
        ? user.emailVerifiedAt.toISOString()
        : null,
      resendAvailableAt,
    };
  }
}
