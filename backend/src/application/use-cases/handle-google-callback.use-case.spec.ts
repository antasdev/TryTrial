import { createHash } from "node:crypto";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { AuthProvider } from "../../domain/enums/auth-provider.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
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
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IAuthSessionStore } from "../interfaces/auth-session-store.interface";
import type { ICryptoService } from "../interfaces/crypto-service.interface";
import type { IGoogleOAuthClient } from "../interfaces/google-oauth-client.interface";
import type { IOAuthStateStore } from "../interfaces/oauth-state-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import type { ITokenService } from "../interfaces/token-service.interface";
import type { IVerificationStore } from "../interfaces/verification-store.interface";
import { HandleGoogleCallbackUseCase } from "./handle-google-callback.use-case";

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

describe("HandleGoogleCallbackUseCase", () => {
  let googleOAuthClient: jest.Mocked<IGoogleOAuthClient>;
  let oauthStateStore: jest.Mocked<IOAuthStateStore>;
  let otpService: jest.Mocked<IOtpService>;
  let googleAuthRepository: jest.Mocked<IGoogleAuthRepository>;
  let tokenService: jest.Mocked<ITokenService>;
  let authSessionStore: jest.Mocked<IAuthSessionStore>;
  let logger: jest.Mocked<IAppLogger>;
  let verificationStore: {
    clearPendingVerification: jest.Mock<Promise<void>, [string]>;
  };
  let cryptoService: jest.Mocked<ICryptoService>;
  let useCase: HandleGoogleCallbackUseCase;

  const baseUserRecord: GoogleAuthUserRecord = {
    userId: "550e8400-e29b-41d4-a716-446655440000",
    email: "rahul@example.com",
    role: UserRole.USER,
    status: AccountStatus.ACTIVE,
    emailVerifiedAt: new Date("2026-12-14T10:00:00.000Z"),
    erasureRequestedAt: null,
    erasureScheduledAt: null,
    erasureCompletedAt: null,
    userName: "rahul",
    displayName: "Rahul Menon",
    linkedProviderUserId: "google-sub-123",
  };

  beforeEach(() => {
    oauthStateStore = {
      storeState: jest.fn(),
      consumeState: jest.fn().mockResolvedValue({
        nonceHash: sha256("valid-nonce"),
        codeVerifier: "pkce-verifier-xyz",
        cookieBindingHash: sha256("cookie-secret-binding"),
        redirectPath: "/passport",
      }),
    };

    googleOAuthClient = {
      buildAuthorizationUrl: jest.fn(),
      exchangeCodeAndVerifyIdToken: jest.fn().mockResolvedValue({
        providerUserId: "google-sub-123",
        email: "Rahul@Example.com",
        emailVerified: true,
        displayName: "Rahul Menon",
        nonce: "valid-nonce",
      }),
    };

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest.fn(),
      hashOtp: jest.fn(),
      hashToken: jest.fn((value: string) => sha256(value)),
    };

    googleAuthRepository = {
      findByExternalIdentity: jest.fn().mockResolvedValue(null),
      findForGoogleAuthByEmail: jest.fn().mockResolvedValue(null),
      createGoogleUserWithProfile: jest.fn().mockResolvedValue({
        user: baseUserRecord,
        createdNewUser: true,
        promotedFromPending: false,
      }),
      linkExternalIdentity: jest.fn().mockResolvedValue({
        user: baseUserRecord,
        promotedFromPending: false,
      }),
    };

    tokenService = {
      issueAuthTokens: jest.fn().mockResolvedValue({
        accessToken: "jwt-access-1",
        accessExpiresInSeconds: 900,
        refreshToken: "jwt-refresh-1",
        refreshTokenHash: "sha256-refresh-1",
        refreshExpiresInSeconds: 604800,
        familyId: "family-1",
        csrfToken: "csrf-1",
      }),
      rotateAuthTokens: jest.fn(),
      verifyAccessToken: jest.fn(),
      verifyRefreshToken: jest.fn(),
      getAccessTokenTtlSeconds: jest.fn().mockReturnValue(900),
    };

    authSessionStore = {
      storeRefreshSession: jest.fn().mockResolvedValue("STORED"),
      rotateRefreshSession: jest.fn(),
      revokeRefreshSessionFamily: jest.fn(),
      revokeAllUserSessions: jest.fn(),
      isUserRevoked: jest.fn(),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    verificationStore = {
      clearPendingVerification: jest
        .fn<Promise<void>, [string]>()
        .mockResolvedValue(undefined),
    };

    cryptoService = {
      createPkceCodeChallenge: jest.fn(),
      constantTimeEquals: jest.fn(
        (left: string, right: string) => left === right,
      ),
    };

    useCase = new HandleGoogleCallbackUseCase(
      googleOAuthClient,
      oauthStateStore,
      otpService,
      googleAuthRepository,
      tokenService,
      authSessionStore,
      logger,
      verificationStore as unknown as IVerificationStore,
      cryptoService,
    );
  });

  const validCommand = {
    code: "google-auth-code",
    state: "valid-state",
    stateCookieValue: "cookie-secret-binding",
  };

  it("Scenario 1: creates new user, profile with generated username, and external identity then issues tokens", async () => {
    const result = await useCase.execute(validCommand);

    expect(googleAuthRepository.createGoogleUserWithProfile).toHaveBeenCalledTimes(1);
    const createCall =
      googleAuthRepository.createGoogleUserWithProfile.mock.calls[0]?.[0];
    expect(createCall?.email).toBe("rahul@example.com");
    expect(createCall?.provider).toBe(AuthProvider.GOOGLE);
    expect(createCall?.providerUserId).toBe("google-sub-123");
    expect(createCall?.displayName).toBe("Rahul Menon");
    expect(createCall?.userNameCandidates).toEqual(
      expect.arrayContaining(["rahul", "rahul01"]),
    );
    expect(authSessionStore.storeRefreshSession).toHaveBeenCalledTimes(1);
    expect(result.isNewUser).toBe(true);
    expect(result.redirectPath).toBe("/passport");
    expect(result.loginResult.response.accessToken).toBe("jwt-access-1");
  });

  it("Scenario 2 (Option A): automatically links verified Google identity to existing active email/password account", async () => {
    const existingActive: GoogleAuthUserRecord = {
      ...baseUserRecord,
      userName: "existing_striker",
      displayName: "Existing User",
      role: UserRole.ADMIN,
      linkedProviderUserId: null,
    };
    googleAuthRepository.findForGoogleAuthByEmail.mockResolvedValueOnce(
      existingActive,
    );
    googleAuthRepository.linkExternalIdentity.mockResolvedValueOnce({
      user: { ...existingActive, linkedProviderUserId: "google-sub-123" },
      promotedFromPending: false,
    });

    const result = await useCase.execute(validCommand);

    expect(googleAuthRepository.createGoogleUserWithProfile).not.toHaveBeenCalled();
    expect(googleAuthRepository.linkExternalIdentity).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: existingActive.userId,
        provider: AuthProvider.GOOGLE,
        providerUserId: "google-sub-123",
      }),
    );
    expect(result.isNewUser).toBe(false);
    expect(result.loginResult.response.user.role).toBe(UserRole.ADMIN);
    expect(result.loginResult.response.user.userName).toBe("existing_striker");
  });

  it("Scenario 3: authenticates already-linked Google identity by stable sub without creating or modifying profile", async () => {
    googleAuthRepository.findByExternalIdentity.mockResolvedValueOnce(
      baseUserRecord,
    );

    const result = await useCase.execute(validCommand);

    expect(googleAuthRepository.findForGoogleAuthByEmail).not.toHaveBeenCalled();
    expect(googleAuthRepository.linkExternalIdentity).not.toHaveBeenCalled();
    expect(googleAuthRepository.createGoogleUserWithProfile).not.toHaveBeenCalled();
    expect(result.isNewUser).toBe(false);
  });

  it("Scenario 4 (Approach 4A): promotes pending verification user and clears pending OTP keys safely", async () => {
    const pendingUser: GoogleAuthUserRecord = {
      ...baseUserRecord,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      linkedProviderUserId: null,
    };
    googleAuthRepository.findForGoogleAuthByEmail.mockResolvedValueOnce(
      pendingUser,
    );
    googleAuthRepository.linkExternalIdentity.mockResolvedValueOnce({
      user: {
        ...pendingUser,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-15T08:00:00.000Z"),
        linkedProviderUserId: "google-sub-123",
      },
      promotedFromPending: true,
    });
    verificationStore.clearPendingVerification.mockRejectedValueOnce(
      new Error("Redis transient error"),
    );

    const result = await useCase.execute(validCommand);

    expect(verificationStore.clearPendingVerification).toHaveBeenCalledWith(
      pendingUser.userId,
    );
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(result.loginResult.response.user.status).toBe(AccountStatus.ACTIVE);
  });

  it("Scenario 5: rejects when existing account is already linked to a different Google sub", async () => {
    googleAuthRepository.findForGoogleAuthByEmail.mockResolvedValueOnce({
      ...baseUserRecord,
      linkedProviderUserId: "other-google-sub-999",
    });

    await expect(useCase.execute(validCommand)).rejects.toThrow(
      GoogleIdentityAlreadyLinkedException,
    );
    expect(googleAuthRepository.linkExternalIdentity).not.toHaveBeenCalled();
  });

  it("Scenario 6: rejects BLOCKED, INACTIVE, and erasure-pending accounts", async () => {
    googleAuthRepository.findByExternalIdentity.mockResolvedValueOnce({
      ...baseUserRecord,
      status: AccountStatus.BLOCKED,
    });
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      AccountSuspendedException,
    );

    googleAuthRepository.findByExternalIdentity.mockResolvedValueOnce({
      ...baseUserRecord,
      status: AccountStatus.INACTIVE,
    });
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      AccountInactiveException,
    );

    googleAuthRepository.findByExternalIdentity.mockResolvedValueOnce({
      ...baseUserRecord,
      status: AccountStatus.INACTIVE,
      erasureRequestedAt: new Date("2026-12-10T00:00:00.000Z"),
      erasureScheduledAt: new Date(Date.now() + 86_400_000),
    });
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      AccountErasurePendingException,
    );
  });

  it("rejects reused/missing state, cookie mismatch, nonce mismatch, unverified email, and OAuth access_denied", async () => {
    oauthStateStore.consumeState.mockResolvedValueOnce(null);
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      GoogleStateInvalidException,
    );

    await expect(
      useCase.execute({ ...validCommand, stateCookieValue: "wrong-cookie" }),
    ).rejects.toThrow(GoogleStateInvalidException);

    googleOAuthClient.exchangeCodeAndVerifyIdToken.mockResolvedValueOnce({
      providerUserId: "google-sub-123",
      email: "rahul@example.com",
      emailVerified: true,
      displayName: "Rahul Menon",
      nonce: "wrong-nonce",
    });
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      GoogleIdTokenInvalidException,
    );

    googleOAuthClient.exchangeCodeAndVerifyIdToken.mockResolvedValueOnce({
      providerUserId: "google-sub-123",
      email: "rahul@example.com",
      emailVerified: false,
      displayName: "Rahul Menon",
      nonce: "valid-nonce",
    });
    await expect(useCase.execute(validCommand)).rejects.toThrow(
      GoogleEmailNotVerifiedException,
    );

    await expect(
      useCase.execute({ state: "valid-state", oauthError: "access_denied" }),
    ).rejects.toThrow(GoogleAuthFailedException);
    expect(oauthStateStore.consumeState).toHaveBeenCalled();
  });
});
