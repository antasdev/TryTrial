import type {
  InitiateGoogleAuthCommand,
  InitiateGoogleAuthResult,
} from "../dto/google-auth.dto";
import type { ICryptoService } from "../interfaces/crypto-service.interface";
import type { IGoogleOAuthClient } from "../interfaces/google-oauth-client.interface";
import type { IOAuthStateStore } from "../interfaces/oauth-state-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";

const OAUTH_STATE_TTL_SECONDS = 600;
const MAX_REDIRECT_PATH_LENGTH = 256;

function sanitizeRelativeRedirectPath(
  rawPath: string | undefined,
): string | null {
  if (typeof rawPath !== "string") {
    return null;
  }

  const trimmed = rawPath.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_REDIRECT_PATH_LENGTH ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n")
  ) {
    return null;
  }

  return trimmed;
}

/**
 * Initiates Google OAuth 2.0 Authorization Code flow with PKCE (S256),
 * single-use Redis state/nonce hashes, and browser cookie binding.
 */
export class InitiateGoogleAuthUseCase {
  constructor(
    private readonly googleOAuthClient: IGoogleOAuthClient,
    private readonly oauthStateStore: IOAuthStateStore,
    private readonly otpService: IOtpService,
    private readonly cryptoService: ICryptoService,
  ) {}

  async execute(
    command: InitiateGoogleAuthCommand = {},
  ): Promise<InitiateGoogleAuthResult> {
    const state = this.otpService.generateOpaqueToken();
    const nonce = this.otpService.generateOpaqueToken();
    const codeVerifier = this.otpService.generateOpaqueToken();
    const cookieBindingToken = this.otpService.generateOpaqueToken();

    const stateHash = this.otpService.hashToken(state);
    const nonceHash = this.otpService.hashToken(nonce);
    const cookieBindingHash = this.otpService.hashToken(cookieBindingToken);
    const codeChallenge =
      this.cryptoService.createPkceCodeChallenge(codeVerifier);

    const redirectPath = sanitizeRelativeRedirectPath(command.redirectPath);

    await this.oauthStateStore.storeState({
      stateHash,
      nonceHash,
      codeVerifier,
      cookieBindingHash,
      redirectPath,
      ttlSeconds: OAUTH_STATE_TTL_SECONDS,
    });

    const authorizationUrl = this.googleOAuthClient.buildAuthorizationUrl({
      state,
      nonce,
      codeChallenge,
    });

    return {
      authorizationUrl,
      stateCookieValue: cookieBindingToken,
      stateCookieMaxAgeSeconds: OAUTH_STATE_TTL_SECONDS,
    };
  }
}
