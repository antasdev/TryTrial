import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
} from "../../domain/exceptions/domain.exception";
import type { LoginExecutionResult } from "../dto/login.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ITokenService } from "../interfaces/token-service.interface";

export interface AccountLifecycleCheckUser {
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
}

export interface SessionIssuableUser extends AccountLifecycleCheckUser {
  userId: string;
  email: string;
  role: UserRole;
  userName: string;
  displayName: string;
}

/**
 * Enforces TryTrial account lifecycle and erasure eligibility prior to issuing
 * authentication tokens (used across password and OAuth login flows).
 */
export function assertAccountCanLogin(user: AccountLifecycleCheckUser): void {
  if (user.status === AccountStatus.BLOCKED) {
    throw new AccountSuspendedException();
  }

  if (user.status === AccountStatus.INACTIVE) {
    if (
      user.erasureRequestedAt &&
      !user.erasureCompletedAt &&
      user.erasureScheduledAt &&
      user.erasureScheduledAt.getTime() > Date.now()
    ) {
      throw new AccountErasurePendingException(
        user.erasureRequestedAt,
        user.erasureScheduledAt,
      );
    }

    throw new AccountInactiveException();
  }

  if (
    user.status === AccountStatus.PENDING_VERIFICATION ||
    user.emailVerifiedAt === null
  ) {
    throw new AccountNotVerifiedException();
  }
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
      : deps.authSessionStore.getUserRevocationTimestamp
        ? await deps.authSessionStore.getUserRevocationTimestamp(user.userId)
        : null;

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
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
    },
    refreshToken: tokens.refreshToken,
    refreshExpiresInSeconds: tokens.refreshExpiresInSeconds,
    csrfToken: tokens.csrfToken,
  };
}
