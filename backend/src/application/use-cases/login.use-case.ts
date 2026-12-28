import {
  AccountErasurePendingException,
  InvalidCredentialsException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { LoginCommand, LoginExecutionResult } from "../dto/login.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import {
  ERASURE_ACTION_TOKEN_TTL_SECONDS,
  type IErasureActionTokenStore,
} from "../interfaces/erasure-action-token-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import { assertAccountCanLogin } from "../../domain/policies/account-lifecycle.policy";
import { issueLoginSession } from "../services/auth-session-issuer";

const DUMMY_ARGON2ID_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$xKKKLLVKnn/AeAQFZW26Ng$tNuQDnygKvkOotW2AkWW2/UjAmn76D16VnlT5lBb48M";

/**
 * Coordinates Week 1 email/password login, Argon2id verification,
 * account lifecycle enforcement, JWT issuance, and Redis refresh-session storage.
 */
export class LoginUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordHasher: IPasswordHasher,
    private readonly tokenService: ITokenService,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly otpService: IOtpService,
    private readonly erasureActionTokenStore: IErasureActionTokenStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: LoginCommand): Promise<LoginExecutionResult> {
    const email = command.email.trim().toLowerCase();
    const user = await this.userRepository.findForLoginByEmail(email);

    if (!user || !user.passwordHash) {
      await this.passwordHasher.verify(DUMMY_ARGON2ID_HASH, command.password);
      throw new InvalidCredentialsException();
    }

    const expectedRevokedBeforeMs =
      await this.authSessionStore.getUserRevocationTimestamp(user.userId);

    const passwordValid = await this.passwordHasher.verify(
      user.passwordHash,
      command.password,
    );
    if (!passwordValid) {
      throw new InvalidCredentialsException();
    }

    try {
      assertAccountCanLogin(user);
    } catch (error) {
      if (
        error instanceof AccountErasurePendingException &&
        user.erasureRequestedAt &&
        user.erasureScheduledAt
      ) {
        let rawActionToken: string;
        let actionTokenHash: string;
        try {
          rawActionToken = this.otpService.generateOpaqueToken();
          actionTokenHash = this.otpService.hashToken(rawActionToken);
        } catch (tokenError) {
          this.logger.error(
            "Failed to generate scoped erasureActionToken on pending-erasure login",
            {
              userId: user.userId,
              errorName:
                tokenError instanceof Error ? tokenError.name : "UnknownError",
            },
          );
          throw tokenError;
        }

        try {
          await this.erasureActionTokenStore.createToken({
            userId: user.userId,
            tokenHash: actionTokenHash,
            ttlSeconds: ERASURE_ACTION_TOKEN_TTL_SECONDS,
          });
        } catch (storeError) {
          this.logger.error(
            "Failed to persist scoped erasureActionToken in Redis on pending-erasure login",
            {
              userId: user.userId,
              errorName:
                storeError instanceof Error ? storeError.name : "UnknownError",
            },
          );
          throw storeError;
        }

        throw new AccountErasurePendingException(
          user.erasureRequestedAt,
          user.erasureScheduledAt,
          rawActionToken,
        );
      }

      throw error;
    }

    return issueLoginSession(
      {
        tokenService: this.tokenService,
        authSessionStore: this.authSessionStore,
        logger: this.logger,
      },
      {
        user,
        expectedRevokedBeforeMs,
        contextLabel: "login",
        onRevoked: () => {
          throw new InvalidCredentialsException();
        },
      },
    );
  }
}
