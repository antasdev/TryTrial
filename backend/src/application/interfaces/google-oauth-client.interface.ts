export const GOOGLE_OAUTH_CLIENT = Symbol("GOOGLE_OAUTH_CLIENT");

export interface BuildGoogleAuthorizationUrlInput {
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface ExchangeGoogleCodeInput {
  code: string;
  codeVerifier: string;
}

export interface VerifiedGoogleIdentity {
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
  nonce: string | null;
}

export interface IGoogleOAuthClient {
  buildAuthorizationUrl(input: BuildGoogleAuthorizationUrlInput): string;
  exchangeCodeAndVerifyIdToken(
    input: ExchangeGoogleCodeInput,
  ): Promise<VerifiedGoogleIdentity>;
}
