import type { ActiveClubMembershipSummary } from "../../domain/entities/user.entity";
import type { AccountLoginLifecycleSnapshot } from "../../domain/policies/account-lifecycle.policy";
import { UserRole } from "../../domain/enums/user-role.enum";
import type { LoginExecutionResult } from "../dto/login.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

export interface SessionIssuableUser extends AccountLoginLifecycleSnapshot {
  userId: string;
  email: string;
  role: UserRole;
  userName: string;
  displayName: string;
  hasPlayerProfile?: boolean;
  activeClubMembership?: ActiveClubMembershipSummary | null;
}

export interface IssueLoginSessionDeps {
  tokenService: ITokenService;
  authSessionStore: IAuthSessionStore;
  logger: IAppLogger;
}

export interface IssueLoginSessionOptions {
  user: SessionIssuableUser;
  expectedRevokedBeforeMs?: number | null;
  onRevoked: () => never;
  contextLabel: string;
}

/**
 * Issues JWT access/refresh token pairs and persists a new Redis refresh family
 * while enforcing user-wide revocation watermarks.
 */
export async function issueLoginSession(
  deps: IssueLoginSessionDeps,
  options: IssueLoginSessionOptions,
): Promise<LoginExecutionResult> {
  const { user, onRevoked, contextLabel } = options;

  const expectedRevokedBeforeMs =
    options.expectedRevokedBeforeMs !== undefined
      ? options.expectedRevokedBeforeMs
      : await deps.authSessionStore.getUserRevocationTimestamp(user.userId);

  let tokens;
  try {
    tokens = await deps.tokenService.issueAuthTokens({
      userId: user.userId,
      role: user.role,
      ...(expectedRevokedBeforeMs !== null
        ? { minIssuedAtMs: expectedRevokedBeforeMs + 1 }
        : {}),
    });
  } catch (error) {
    deps.logger.error(
      `Failed to generate authentication tokens on ${contextLabel}`,
      {
        userId: user.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
    );
    throw error;
  }

  let storeOutcome;
  try {
    storeOutcome = await deps.authSessionStore.storeRefreshSession({
      userId: user.userId,
      familyId: tokens.familyId,
      refreshTokenHash: tokens.refreshTokenHash,
      ttlSeconds: tokens.refreshExpiresInSeconds,
      ...(expectedRevokedBeforeMs !== null ? { expectedRevokedBeforeMs } : {}),
    });
  } catch (error) {
    deps.logger.error(
      `Failed to persist ${contextLabel} refresh session in Redis`,
      {
        userId: user.userId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
    );
    throw error;
  }

  if (storeOutcome === "REVOKED") {
    onRevoked();
  }

  return {
    response: {
      accessToken: tokens.accessToken,
      expiresInSeconds: tokens.accessExpiresInSeconds,
      user: {
        id: user.userId,
        email: user.email,
        role: user.role,
        status: user.status,
        userName: user.userName,
        displayName: user.displayName,
        hasPlayerProfile: Boolean(user.hasPlayerProfile),
        activeClubMembership: user.activeClubMembership
          ? {
              membershipId: user.activeClubMembership.membershipId,
              clubId: user.activeClubMembership.clubId,
              clubName: user.activeClubMembership.clubName,
              role: user.activeClubMembership.role,
              joinedAt: user.activeClubMembership.joinedAt.toISOString(),
            }
          : null,
      },
    },
    refreshToken: tokens.refreshToken,
    refreshExpiresInSeconds: tokens.refreshExpiresInSeconds,
    csrfToken: tokens.csrfToken,
  };
}
