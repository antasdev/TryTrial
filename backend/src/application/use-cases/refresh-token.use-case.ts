import { AccountStatus } from "../../domain/enums/account-status.enum";
import {
  AccountInactiveException,
  AccountSuspendedException,
  RefreshTokenInvalidException,
  RefreshTokenReuseDetectedException,
} from "../../domain/exceptions/domain.exception";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface";
import type {
  RefreshTokenCommand,
  RefreshTokenExecutionResult,
} from "../dto/refresh-token.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type {
  IAuthSessionStore,
  RotateRefreshSessionStatus,
} from "../interfaces/auth-session-store.interface";
import type {
  IssuedAuthTokens,
  ITokenService,
} from "../interfaces/token-service.interface";

/**
 * Coordinates Week 1 refresh token verification, authoritative PostgreSQL
 * account status enforcement, atomic Redis token rotation, and reuse detection.
 */
export class RefreshTokenUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenService: ITokenService,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: RefreshTokenCommand,
  ): Promise<RefreshTokenExecutionResult> {
    const rawRefreshToken =
      typeof command.refreshToken === "string"
        ? command.refreshToken.trim()
        : "";

    if (rawRefreshToken.length === 0) {
      throw new RefreshTokenInvalidException();
    }

    const verification =
      await this.tokenService.verifyRefreshToken(rawRefreshToken);

    if (verification.status !== "VALID") {
      throw new RefreshTokenInvalidException();
    }

    const { claims } = verification;
    const user = await this.userRepository.findForSessionById(claims.userId);

    if (!user) {
      await this.revokeFamilySafely(claims.userId, claims.familyId);
      throw new RefreshTokenInvalidException();
    }

    if (user.status === AccountStatus.BLOCKED) {
      await this.revokeAllUserSessionsSafely(user.userId, claims.familyId);
      throw new AccountSuspendedException();
    }

    if (user.status === AccountStatus.INACTIVE) {
      await this.revokeAllUserSessionsSafely(user.userId, claims.familyId);
      throw new AccountInactiveException();
    }

    if (
      user.status === AccountStatus.PENDING_VERIFICATION ||
      user.emailVerifiedAt === null
    ) {
      await this.revokeFamilySafely(user.userId, claims.familyId);
      throw new RefreshTokenInvalidException();
    }

    const revokedBeforeMs = this.authSessionStore.getUserRevocationTimestamp
      ? await this.authSessionStore.getUserRevocationTimestamp(user.userId)
      : null;

    if (
      revokedBeforeMs !== null &&
      (revokedBeforeMs === 1 ||
        claims.issuedAtMs === undefined ||
        claims.issuedAtMs <= revokedBeforeMs)
    ) {
      await this.revokeFamilySafely(user.userId, claims.familyId);
      throw new RefreshTokenInvalidException();
    }

    let rotatedTokens: IssuedAuthTokens;
    try {
      rotatedTokens = await this.tokenService.rotateAuthTokens({
        userId: user.userId,
        role: user.role,
        familyId: claims.familyId,
        ...(revokedBeforeMs !== null
          ? { minIssuedAtMs: revokedBeforeMs + 1 }
          : {}),
      });
    } catch (error) {
      this.logger.error("Failed to generate rotated authentication tokens", {
        userId: user.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    let rotationStatus: RotateRefreshSessionStatus;
    try {
      rotationStatus = await this.authSessionStore.rotateRefreshSession({
        userId: user.userId,
        familyId: claims.familyId,
        currentRefreshTokenHash: claims.refreshTokenHash,
        newRefreshTokenHash: rotatedTokens.refreshTokenHash,
        ttlSeconds: rotatedTokens.refreshExpiresInSeconds,
        ...(revokedBeforeMs !== null
          ? { expectedRevokedBeforeMs: revokedBeforeMs }
          : {}),
      });
    } catch (error) {
      this.logger.error("Failed to rotate refresh session in Redis", {
        userId: user.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    switch (rotationStatus) {
      case "ROTATED":
        return {
          accessToken: rotatedTokens.accessToken,
          accessExpiresInSeconds: rotatedTokens.accessExpiresInSeconds,
          refreshToken: rotatedTokens.refreshToken,
          refreshExpiresInSeconds: rotatedTokens.refreshExpiresInSeconds,
          csrfToken: rotatedTokens.csrfToken,
        };
      case "REUSE_DETECTED":
        this.logger.warn(
          "Refresh token reuse detected; session family revoked",
          {
            userId: user.userId,
            familyId: claims.familyId,
          },
        );
        throw new RefreshTokenReuseDetectedException();
      case "MISSING":
      case "EXPIRED":
        throw new RefreshTokenInvalidException();
    }
  }

  private async revokeFamilySafely(
    userId: string,
    familyId: string,
  ): Promise<void> {
    try {
      await this.authSessionStore.revokeRefreshSessionFamily(userId, familyId);
    } catch (error) {
      this.logger.error("Failed to revoke refresh session family in Redis", {
        userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }
  }

  private async revokeAllUserSessionsSafely(
    userId: string,
    currentFamilyId: string,
  ): Promise<void> {
    try {
      await this.authSessionStore.revokeAllUserSessions({
        userId,
        currentFamilyId,
        accessRevocationTtlSeconds:
          this.tokenService.getAccessTokenTtlSeconds(),
      });
    } catch (error) {
      this.logger.error("Failed to revoke all user sessions in Redis", {
        userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }
  }
}
