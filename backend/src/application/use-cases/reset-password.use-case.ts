import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountInactiveException,
  AccountSuspendedException,
  PasswordResetFinalizationException,
  PasswordResetTokenInvalidException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  ResetPasswordCommand,
  ResetPasswordResult,
} from "../dto/reset-password.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { IPasswordResetStore } from "../interfaces/password-reset-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/;
const RESET_LOCK_TTL_MS = 15_000;
const CONSUME_RETRY_ATTEMPTS = 2;

/**
 * Coordinates atomic two-phase password reset token reservation, session &
 * access-token revocation, Argon2id hashing, PostgreSQL password update, and
 * non-reversible post-commit token consumption.
 */
export class ResetPasswordUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly otpService: IOtpService,
    private readonly passwordHasher: IPasswordHasher,
    private readonly passwordResetStore: IPasswordResetStore,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly tokenService: ITokenService,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: ResetPasswordCommand): Promise<ResetPasswordResult> {
    const rawToken =
      typeof command.token === "string" ? command.token.trim() : "";

    if (!OPAQUE_TOKEN_PATTERN.test(rawToken)) {
      throw new PasswordResetTokenInvalidException();
    }

    const tokenHash = this.otpService.hashToken(rawToken);
    const lockToken = this.otpService.generateOpaqueToken();

    const reservation = await this.passwordResetStore.reserveResetToken({
      tokenHash,
      lockToken,
      lockTtlMs: RESET_LOCK_TTL_MS,
    });

    if (reservation.status !== "RESERVED") {
      throw new PasswordResetTokenInvalidException();
    }

    const { userId } = reservation;
    let newPasswordHash: string;

    try {
      const user = await this.userRepository.findForPasswordResetById(userId);
      if (!user) {
        throw new PasswordResetTokenInvalidException();
      }

      if (user.status === AccountStatus.BLOCKED) {
        throw new AccountSuspendedException();
      }

      if (user.status === AccountStatus.INACTIVE) {
        throw new AccountInactiveException();
      }

      if (
        user.status !== AccountStatus.ACTIVE ||
        user.emailVerifiedAt === null
      ) {
        throw new PasswordResetTokenInvalidException();
      }

      // Revoke all refresh session families and activate user-wide access-token
      // revocation before hashing and updating the password in PostgreSQL.
      await this.authSessionStore.revokeAllUserSessions({
        userId: user.userId,
        accessRevocationTtlSeconds:
          this.tokenService.getAccessTokenTtlSeconds(),
      });

      newPasswordHash = await this.passwordHasher.hash(command.newPassword);

      // Abort safely before touching PostgreSQL if superseded while hashing.
      if (this.passwordResetStore.confirmResetTokenReservation) {
        const stillCurrent =
          await this.passwordResetStore.confirmResetTokenReservation(
            tokenHash,
            lockToken,
          );
        if (!stillCurrent) {
          throw new PasswordResetTokenInvalidException();
        }
      }

      const updated = await this.userRepository.updatePasswordHash(
        user.userId,
        newPasswordHash,
      );

      if (!updated) {
        throw new PasswordResetTokenInvalidException();
      }
    } catch (error) {
      // Pre-commit or DB update failure: safely revert reservation to PENDING
      // so a valid reset token is preserved for retry.
      await this.safeReleaseReservation(tokenHash, lockToken, userId);
      throw error;
    }

    // PostgreSQL has committed the new password. Never revert the reservation
    // back to PENDING from this point onward.
    // Re-run revocation post-commit so any overlapping old-password login or
    // refresh in-flight during Argon2/DB commit cannot leave an active session.
    try {
      await this.authSessionStore.revokeAllUserSessions({
        userId,
        accessRevocationTtlSeconds:
          this.tokenService.getAccessTokenTtlSeconds(),
      });
    } catch (error) {
      this.logger.error(
        "Failed to finalize post-commit session revocation after DB password update",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw new PasswordResetFinalizationException();
    }

    const consumed = await this.consumeTokenWithRetry(
      tokenHash,
      userId,
      lockToken,
    );

    if (!consumed) {
      throw new PasswordResetFinalizationException();
    }

    return {
      passwordReset: true,
      message:
        "Your password has been reset. Please sign in with your new password.",
    };
  }

  private async consumeTokenWithRetry(
    tokenHash: string,
    userId: string,
    lockToken: string,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= CONSUME_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const consumed = await this.passwordResetStore.consumeResetToken(
          tokenHash,
          userId,
          lockToken,
        );
        if (consumed) {
          return true;
        }
        this.logger.warn(
          "Password reset token consumption returned false after DB password update",
          { userId, attempt },
        );
        return false;
      } catch (error) {
        this.logger.error(
          "Failed to consume password reset token after DB password update",
          {
            userId,
            attempt,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        );
      }
    }

    return false;
  }

  private async safeReleaseReservation(
    tokenHash: string,
    lockToken: string,
    userId: string,
  ): Promise<void> {
    try {
      await this.passwordResetStore.releaseResetTokenReservation(
        tokenHash,
        lockToken,
      );
    } catch (releaseError) {
      this.logger.warn(
        "Failed to release Redis password reset reservation after pre-commit failure",
        {
          userId,
          errorName:
            releaseError instanceof Error ? releaseError.name : "UnknownError",
        },
      );
    }
  }
}
