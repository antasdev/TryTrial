import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import {
  BuildGoogleAuthorizationUrlInput,
  ExchangeGoogleCodeInput,
  IGoogleOAuthClient,
  VerifiedGoogleIdentity,
} from "../../application/interfaces/google-oauth-client.interface";
import { GoogleIdTokenInvalidException } from "../../domain/exceptions/domain.exception";

const VALID_GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);

interface ValidatedGoogleConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}

@Injectable()
export class GoogleOAuthService implements IGoogleOAuthClient, OnModuleInit {
  private oauthClient: OAuth2Client | null = null;
  private cachedConfigKey: string | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Inject(APP_LOGGER) private readonly logger: IAppLogger,
  ) {}

  onModuleInit(): void {
    if (this.configService.get<string>("NODE_ENV") === "test") {
      return;
    }

    this.getValidatedConfig();
  }

  buildAuthorizationUrl(input: BuildGoogleAuthorizationUrlInput): string {
    const config = this.getValidatedConfig();
    const client = this.getOrCreateClient(config);

    return client.generateAuthUrl({
      access_type: "online",
      scope: ["openid", "email", "profile"],
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      prompt: "select_account",
      redirect_uri: config.callbackUrl,
    });
  }

  async exchangeCodeAndVerifyIdToken(
    input: ExchangeGoogleCodeInput,
  ): Promise<VerifiedGoogleIdentity> {
    const config = this.getValidatedConfig();
    const client = this.getOrCreateClient(config);

    let idToken: string | undefined;
    try {
      const tokenResponse = await client.getToken({
        code: input.code,
        codeVerifier: input.codeVerifier,
        redirect_uri: config.callbackUrl,
      });
      idToken = tokenResponse.tokens.id_token ?? undefined;
    } catch (error) {
      this.logger.warn("Google OAuth authorization code exchange failed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw new GoogleIdTokenInvalidException();
    }

    if (!idToken) {
      this.logger.warn("Google OAuth token response omitted id_token");
      throw new GoogleIdTokenInvalidException();
    }

    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: config.clientId,
      });
      const payload = ticket.getPayload();

      if (!payload) {
        throw new GoogleIdTokenInvalidException();
      }

      if (!payload.iss || !VALID_GOOGLE_ISSUERS.has(payload.iss)) {
        throw new GoogleIdTokenInvalidException();
      }

      if (payload.aud !== config.clientId) {
        throw new GoogleIdTokenInvalidException();
      }

      if (
        typeof payload.exp !== "number" ||
        !Number.isFinite(payload.exp) ||
        payload.exp * 1000 <= Date.now()
      ) {
        throw new GoogleIdTokenInvalidException();
      }

      if (typeof payload.sub !== "string" || payload.sub.trim().length === 0) {
        throw new GoogleIdTokenInvalidException();
      }

      if (
        typeof payload.email !== "string" ||
        payload.email.trim().length === 0
      ) {
        throw new GoogleIdTokenInvalidException();
      }

      return {
        providerUserId: payload.sub.trim(),
        email: payload.email.trim().toLowerCase(),
        emailVerified: payload.email_verified === true,
        displayName: typeof payload.name === "string" ? payload.name : null,
        nonce: typeof payload.nonce === "string" ? payload.nonce : null,
      };
    } catch (error) {
      if (error instanceof GoogleIdTokenInvalidException) {
        throw error;
      }
      this.logger.warn("Google OIDC ID token verification failed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw new GoogleIdTokenInvalidException();
    }
  }

  private getOrCreateClient(config: ValidatedGoogleConfig): OAuth2Client {
    const configKey = `${config.clientId}|${config.callbackUrl}`;
    if (!this.oauthClient || this.cachedConfigKey !== configKey) {
      this.oauthClient = new OAuth2Client({
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        redirectUri: config.callbackUrl,
      });
      this.cachedConfigKey = configKey;
    }

    return this.oauthClient;
  }

  private getValidatedConfig(): ValidatedGoogleConfig {
    const clientId = this.configService.get<string>("GOOGLE_CLIENT_ID")?.trim();
    const clientSecret = this.configService
      .get<string>("GOOGLE_CLIENT_SECRET")
      ?.trim();
    const callbackUrl = this.configService
      .get<string>("GOOGLE_CALLBACK_URL")
      ?.trim();

    if (!clientId) {
      throw new Error("GOOGLE_CLIENT_ID environment variable is required.");
    }
    if (!clientSecret) {
      throw new Error("GOOGLE_CLIENT_SECRET environment variable is required.");
    }
    if (!callbackUrl) {
      throw new Error("GOOGLE_CALLBACK_URL environment variable is required.");
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(callbackUrl);
    } catch {
      throw new Error(
        "GOOGLE_CALLBACK_URL must be a valid http or https URL.",
      );
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("GOOGLE_CALLBACK_URL must use http or https protocol.");
    }

    return {
      clientId,
      clientSecret,
      callbackUrl,
    };
  }
}
