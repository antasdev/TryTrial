import { timingSafeEqual } from "node:crypto";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { AuthProvider } from "../../domain/enums/auth-provider.enum";
import {
  AccountErasurePendingException,
  AccountInactiveException,
  AccountSuspendedException,
  GoogleAuthFailedException,
  GoogleEmailNotVerifiedException,
  GoogleIdTokenInvalidException,
  GoogleIdentityAlreadyLinkedException,
  GoogleStateInvalidException,
} from "../../domain/exceptions/domain.exception";
import type {
  GoogleAuthUserRecord,
  IGoogleAuthRepository,
} from "../../domain/repositories/google-auth.repository.interface";
import type {
  GoogleCallbackExecutionResult,
  HandleGoogleCallbackCommand,
} from "../dto/google-auth.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { IGoogleOAuthClient } from "../interfaces/google-oauth-client.interface";
import type { IOAuthStateStore } from "../interfaces/oauth-state-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import {
  assertAccountCanLogin,
  issueLoginSession,
} from "../services/auth-session-issuer";
import {
  buildGoogleUsernameCandidates,
  resolveGoogleDisplayName,
} from "../services/username-generator";

function safeHashEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, "utf8");
  const rightBuf = Buffer.from(right, "utf8");
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

/**
 * Completes Google OAuth callback authentication under Option A (automatic linking
 * when Google's verified email matches an existing TryTrial account), enforcing
 * PKCE, single-use state/cookie binding, OIDC nonce, account lifecycle checks,
 * and safe promotion of pending accounts.
 */
export class HandleGoogleCallbackUseCase {
  constructor(
    private readonly googleOAuthClient: IGoogleOAuthClient,
    private readonly oauthStateStore: IOAuthStateStore,
    private readonly otpService: IOtpService,
    private readonly googleAuthRepository: IGoogleAuthRepository,
    private readonly tokenService: ITokenService,
    private readonly authSessionStore: IAuthSessionStore,
    private readonly logger: IAppLogger,
    private readonly verificationStore?: IVerificationStore,
  ) {}

  async execute(
    command: HandleGoogleCallbackCommand,
  ): Promise<GoogleCallbackExecutionResult> {
    const rawState =
      typeof command.state === "string" ? command.state.trim() : "";

    if (
      typeof command.oauthError === "string" &&
      command.oauthError.trim().length > 0
    ) {
      if (rawState.length > 0) {
        await this.safeConsumeState(this.otpService.hashToken(rawState));
      }
      throw new GoogleAuthFailedException();
    }

    const code = typeof command.code === "string" ? command.code.trim() : "";
    const stateCookieValue =
      typeof command.stateCookieValue === "string"
        ? command.stateCookieValue.trim()
        : "";

    if (!code || !rawState || !stateCookieValue) {
      throw new GoogleStateInvalidException();
    }

    const stateHash = this.otpService.hashToken(rawState);
    const consumedState = await this.oauthStateStore.consumeState(stateHash);
    if (!consumedState) {
      throw new GoogleStateInvalidException();
    }

    const cookieBindingHash = this.otpService.hashToken(stateCookieValue);
    if (!safeHashEqual(cookieBindingHash, consumedState.cookieBindingHash)) {
      throw new GoogleStateInvalidException();
    }

    const identity = await this.googleOAuthClient.exchangeCodeAndVerifyIdToken({
      code,
      codeVerifier: consumedState.codeVerifier,
    });

    if (!identity.nonce || identity.nonce.trim().length === 0) {
      throw new GoogleIdTokenInvalidException();
    }

    const actualNonceHash = this.otpService.hashToken(identity.nonce.trim());
    if (!safeHashEqual(actualNonceHash, consumedState.nonceHash)) {
      throw new GoogleIdTokenInvalidException();
    }

    if (identity.emailVerified !== true) {
      throw new GoogleEmailNotVerifiedException();
    }

    const providerUserId = identity.providerUserId.trim();
    const email = identity.email.trim().toLowerCase();
    if (!providerUserId || !email) {
      throw new GoogleIdTokenInvalidException();
    }

    const { user, isNewUser } = await this.resolveOrCreateUser({
      providerUserId,
      email,
      rawDisplayName: identity.displayName,
    });

    assertAccountCanLogin(user);

    const loginResult = await issueLoginSession(
      {
        tokenService: this.tokenService,
        authSessionStore: this.authSessionStore,
        logger: this.logger,
      },
      {
        user,
        contextLabel: "google oauth",
        onRevoked: () => {
          throw new GoogleAuthFailedException(
            "Unable to issue authentication session for this account.",
          );
        },
      },
    );

    return {
      loginResult,
      isNewUser,
      redirectPath: consumedState.redirectPath,
    };
  }

  private async resolveOrCreateUser(params: {
    providerUserId: string;
    email: string;
    rawDisplayName: string | null;
  }): Promise<{ user: GoogleAuthUserRecord; isNewUser: boolean }> {
    const existingLinked =
      await this.googleAuthRepository.findByExternalIdentity(
        AuthProvider.GOOGLE,
        params.providerUserId,
      );

    if (existingLinked) {
      assertAccountCanLogin(existingLinked);
      return { user: existingLinked, isNewUser: false };
    }

    const existingByEmail =
      await this.googleAuthRepository.findForGoogleAuthByEmail(
        AuthProvider.GOOGLE,
        params.email,
      );

    if (existingByEmail) {
      this.assertNotSuspendedOrInactive(existingByEmail);

      if (
        existingByEmail.linkedProviderUserId !== null &&
        existingByEmail.linkedProviderUserId !== params.providerUserId
      ) {
        throw new GoogleIdentityAlreadyLinkedException();
      }

      const linked = await this.googleAuthRepository.linkExternalIdentity({
        userId: existingByEmail.userId,
        provider: AuthProvider.GOOGLE,
        providerUserId: params.providerUserId,
        emailVerifiedAt: new Date(),
      });

      if (linked.promotedFromPending) {
        await this.clearPendingVerificationSafely(linked.user.userId);
      }

      return { user: linked.user, isNewUser: false };
    }

    const userNameCandidates = buildGoogleUsernameCandidates(params.email);
    const displayName = resolveGoogleDisplayName(
      params.rawDisplayName,
      userNameCandidates[0] ?? "player",
    );

    const created = await this.googleAuthRepository.createGoogleUserWithProfile(
      {
        email: params.email,
        provider: AuthProvider.GOOGLE,
        providerUserId: params.providerUserId,
        userNameCandidates,
        displayName,
        emailVerifiedAt: new Date(),
      },
    );

    if (created.promotedFromPending) {
      await this.clearPendingVerificationSafely(created.user.userId);
    }

    return { user: created.user, isNewUser: created.createdNewUser };
  }

  private assertNotSuspendedOrInactive(user: GoogleAuthUserRecord): void {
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
  }

  private async clearPendingVerificationSafely(userId: string): Promise<void> {
    if (!this.verificationStore?.clearPendingVerification) {
      return;
    }

    try {
      await this.verificationStore.clearPendingVerification(userId);
    } catch (error) {
      this.logger.warn(
        "Pending verification cleanup in Redis failed after Google promotion",
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
      );
    }
  }

  private async safeConsumeState(stateHash: string): Promise<void> {
    try {
      await this.oauthStateStore.consumeState(stateHash);
    } catch {
      // Best-effort cleanup when user cancels consent on Google.
    }
  }
}
