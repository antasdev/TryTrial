import { InvalidCredentialsException } from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type { LoginCommand, LoginExecutionResult } from "../dto/login.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import {
  assertAccountCanLogin,
  issueLoginSession,
} from "../services/auth-session-issuer";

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
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: LoginCommand): Promise<LoginExecutionResult> {
    const email = command.email.trim().toLowerCase();
    const user = await this.userRepository.findForLoginByEmail(email);

    if (!user || !user.passwordHash) {
      await this.passwordHasher.verify(DUMMY_ARGON2ID_HASH, command.password);
      throw new InvalidCredentialsException();
    }

    const expectedRevokedBeforeMs = this.authSessionStore
      .getUserRevocationTimestamp
      ? await this.authSessionStore.getUserRevocationTimestamp(user.userId)
      : null;

    const passwordValid = await this.passwordHasher.verify(
      user.passwordHash,
      command.password,
    );
    if (!passwordValid) {
      throw new InvalidCredentialsException();
    }

    assertAccountCanLogin(user);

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
