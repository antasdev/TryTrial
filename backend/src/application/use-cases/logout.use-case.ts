import type { LogoutCommand, LogoutResult } from "../dto/logout.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

/**
 * Coordinates single-session logout by verifying the refresh JWT cookie and
 * revoking only its session family in Redis without altering other sessions.
 */
export class LogoutUseCase {
  constructor(
    private readonly tokenService: ITokenService,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: LogoutCommand): Promise<LogoutResult> {
    const rawRefreshToken =
      typeof command.refreshToken === "string"
        ? command.refreshToken.trim()
        : "";

    if (rawRefreshToken.length === 0) {
      return { loggedOut: true };
    }

    const verification =
      await this.tokenService.verifyRefreshToken(rawRefreshToken);

    if (verification.status !== "VALID") {
      return { loggedOut: true };
    }

    const { claims } = verification;
    try {
      await this.authSessionStore.revokeRefreshSessionFamily(
        claims.userId,
        claims.familyId,
      );
    } catch (error) {
      this.logger.error("Failed to revoke refresh session family on logout", {
        userId: claims.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    return { loggedOut: true };
  }
}
