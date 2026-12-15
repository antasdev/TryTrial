import { ConfigService } from "@nestjs/config";
import type { IAppLogger } from "../../application/interfaces/app-logger.interface";
import { GoogleIdTokenInvalidException } from "../../domain/exceptions/domain.exception";
import { GoogleOAuthService } from "./google-oauth.service";

const mockGenerateAuthUrl = jest.fn();
const mockGetToken = jest.fn();
const mockVerifyIdToken = jest.fn();

jest.mock("google-auth-library", () => ({
  CodeChallengeMethod: {
    S256: "S256",
  },
  OAuth2Client: jest.fn().mockImplementation(() => ({
    generateAuthUrl: mockGenerateAuthUrl,
    getToken: mockGetToken,
    verifyIdToken: mockVerifyIdToken,
  })),
}));

describe("GoogleOAuthService", () => {
  const logger: jest.Mocked<IAppLogger> = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  const makeConfig = (values: Record<string, string | undefined>) =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  const validEnv = {
    NODE_ENV: "development",
    GOOGLE_CLIENT_ID: "google-client-id.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "google-client-secret-value",
    GOOGLE_CALLBACK_URL: "http://localhost:3000/api/v1/auth/google/callback",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("validates Google config during onModuleInit outside test mode", () => {
    expect(() =>
      new GoogleOAuthService(
        makeConfig({ ...validEnv, GOOGLE_CALLBACK_URL: "" }),
        logger,
      ).onModuleInit(),
    ).toThrow("GOOGLE_CALLBACK_URL environment variable is required.");

    expect(() =>
      new GoogleOAuthService(
        makeConfig({ ...validEnv, NODE_ENV: "test", GOOGLE_CLIENT_ID: "" }),
        logger,
      ).onModuleInit(),
    ).not.toThrow();

    expect(() =>
      new GoogleOAuthService(makeConfig(validEnv), logger).onModuleInit(),
    ).not.toThrow();
  });

  it("builds Google authorization URL with PKCE S256 and OIDC scopes", () => {
    mockGenerateAuthUrl.mockReturnValueOnce(
      "https://accounts.google.com/o/oauth2/v2/auth?state=s1",
    );
    const service = new GoogleOAuthService(makeConfig(validEnv), logger);

    const url = service.buildAuthorizationUrl({
      state: "s1",
      nonce: "n1",
      codeChallenge: "c1",
    });

    expect(url).toBe("https://accounts.google.com/o/oauth2/v2/auth?state=s1");
    expect(mockGenerateAuthUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: ["openid", "email", "profile"],
        state: "s1",
        nonce: "n1",
        code_challenge: "c1",
        code_challenge_method: "S256",
        redirect_uri: validEnv.GOOGLE_CALLBACK_URL,
      }),
    );
  });

  it("exchanges code and verifies ID token claims including issuer, audience, and expiration", async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 300;
    mockGetToken.mockResolvedValueOnce({
      tokens: { id_token: "signed-id-token" },
    });
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        iss: "https://accounts.google.com",
        aud: validEnv.GOOGLE_CLIENT_ID,
        exp: futureExp,
        sub: "google-sub-abc",
        email: "Rahul@Example.com",
        email_verified: true,
        name: "Rahul Menon",
        nonce: "nonce-123",
      }),
    });

    const service = new GoogleOAuthService(makeConfig(validEnv), logger);
    const identity = await service.exchangeCodeAndVerifyIdToken({
      code: "auth-code",
      codeVerifier: "pkce-verifier",
    });

    expect(identity).toEqual({
      providerUserId: "google-sub-abc",
      email: "rahul@example.com",
      emailVerified: true,
      displayName: "Rahul Menon",
      nonce: "nonce-123",
    });
  });

  it("rejects expired, wrong-audience, wrong-issuer, or invalid ID tokens", async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 300;
    const service = new GoogleOAuthService(makeConfig(validEnv), logger);

    mockGetToken.mockResolvedValueOnce({ tokens: { id_token: "tok" } });
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        iss: "https://evil-issuer.example",
        aud: validEnv.GOOGLE_CLIENT_ID,
        exp: futureExp,
        sub: "sub-1",
        email: "a@b.com",
      }),
    });
    await expect(
      service.exchangeCodeAndVerifyIdToken({ code: "c", codeVerifier: "v" }),
    ).rejects.toThrow(GoogleIdTokenInvalidException);

    mockGetToken.mockResolvedValueOnce({ tokens: { id_token: "tok" } });
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        iss: "https://accounts.google.com",
        aud: "wrong-client-id",
        exp: futureExp,
        sub: "sub-1",
        email: "a@b.com",
      }),
    });
    await expect(
      service.exchangeCodeAndVerifyIdToken({ code: "c", codeVerifier: "v" }),
    ).rejects.toThrow(GoogleIdTokenInvalidException);

    mockGetToken.mockResolvedValueOnce({ tokens: { id_token: "tok" } });
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        iss: "https://accounts.google.com",
        aud: validEnv.GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) - 60,
        sub: "sub-1",
        email: "a@b.com",
      }),
    });
    await expect(
      service.exchangeCodeAndVerifyIdToken({ code: "c", codeVerifier: "v" }),
    ).rejects.toThrow(GoogleIdTokenInvalidException);
  });
});
