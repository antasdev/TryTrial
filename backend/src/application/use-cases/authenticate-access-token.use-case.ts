import { AccessTokenUnauthorizedException } from "../../domain/exceptions/domain.exception";
import { assertAccountCanLogin } from "../../domain/policies/account-lifecycle.policy";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  AuthenticateAccessTokenCommand,
  AuthenticatedUser,
} from "../dto/authenticated-user.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthenticateAccessTokenUseCase } from "../interfaces/authenticate-access-token-use-case.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";


export class AuthenticateAccessTokenUseCase
  implements IAuthenticateAccessTokenUseCase
{
  constructor(
    private readonly tokenService: ITokenService,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly userRepository: IUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: AuthenticateAccessTokenCommand,
  ): Promise<AuthenticatedUser> {
    const rawToken =
      typeof command.accessToken === "string" ? command.accessToken.trim() : "";

    if (rawToken.length === 0) {
      throw new AccessTokenUnauthorizedException();
    }

    const verification = await this.tokenService.verifyAccessToken(rawToken);
    if (verification.status !== "VALID") {
      throw new AccessTokenUnauthorizedException();
    }

    const { claims } = verification;

    let revoked: boolean;
    try {
      revoked =
        claims.issuedAtMs !== undefined
          ? await this.authSessionStore.isUserRevoked(
              claims.userId,
              claims.issuedAtMs,
            )
          : await this.authSessionStore.isUserRevoked(claims.userId);
    } catch (error) {
      this.logger.error(
        "Failed to check user revocation status in Redis during access authentication",
        {
          userId: claims.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (revoked) {
      throw new AccessTokenUnauthorizedException();
    }

    let user;
    try {
      user = await this.userRepository.findForSessionById(claims.userId);
    } catch (error) {
      this.logger.error(
        "Failed to load user session state from PostgreSQL during access authentication",
        {
          userId: claims.userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
      throw error;
    }

    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    assertAccountCanLogin(user);

    return {
      userId: user.userId,
      email: user.email,
      role: user.role,
      status: user.status,
    };
  }
}
