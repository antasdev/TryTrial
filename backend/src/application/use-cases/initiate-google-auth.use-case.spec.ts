import { createHash } from "node:crypto";
import type { ICryptoService } from "../interfaces/crypto-service.interface";
import type { IGoogleOAuthClient } from "../interfaces/google-oauth-client.interface";
import type { IOAuthStateStore } from "../interfaces/oauth-state-store.interface";
import type { IOtpService } from "../interfaces/otp-service.interface";
import { InitiateGoogleAuthUseCase } from "./initiate-google-auth.use-case";

describe("InitiateGoogleAuthUseCase", () => {
  let googleOAuthClient: jest.Mocked<IGoogleOAuthClient>;
  let oauthStateStore: jest.Mocked<IOAuthStateStore>;
  let otpService: jest.Mocked<IOtpService>;
  let cryptoService: jest.Mocked<ICryptoService>;
  let useCase: InitiateGoogleAuthUseCase;

  beforeEach(() => {
    let counter = 0;
    const tokens = [
      "raw-state-token-001",
      "raw-nonce-token-002",
      "raw-code-verifier-003",
      "raw-cookie-binding-004",
    ];

    otpService = {
      generateOtp: jest.fn(),
      generateOpaqueToken: jest.fn(() => {
        const value = tokens[counter] ?? `token-${counter}`;
        counter += 1;
        return value;
      }),
      hashOtp: jest.fn(),
      hashToken: jest.fn((value: string) =>
        createHash("sha256").update(value).digest("hex"),
      ),
    };

    oauthStateStore = {
      storeState: jest.fn().mockResolvedValue(undefined),
      consumeState: jest.fn(),
    };

    cryptoService = {
      createPkceCodeChallenge: jest.fn((verifier: string) =>
        createHash("sha256").update(verifier).digest("base64url"),
      ),
      constantTimeEquals: jest.fn(),
    };

    googleOAuthClient = {
      buildAuthorizationUrl: jest
        .fn()
        .mockReturnValue(
          "https://accounts.google.com/o/oauth2/v2/auth?mock=1",
        ),
      exchangeCodeAndVerifyIdToken: jest.fn(),
    };

    useCase = new InitiateGoogleAuthUseCase(
      googleOAuthClient,
      oauthStateStore,
      otpService,
      cryptoService,
    );
  });

  it("stores hashed state, nonce, cookie binding, PKCE S256 challenge and returns authorization URL", async () => {
    const result = await useCase.execute({ redirectPath: "/passport?tab=1" });

    const expectedStateHash = createHash("sha256")
      .update("raw-state-token-001")
      .digest("hex");
    const expectedNonceHash = createHash("sha256")
      .update("raw-nonce-token-002")
      .digest("hex");
    const expectedCookieHash = createHash("sha256")
      .update("raw-cookie-binding-004")
      .digest("hex");
    const expectedCodeChallenge = createHash("sha256")
      .update("raw-code-verifier-003")
      .digest("base64url");

    expect(oauthStateStore.storeState).toHaveBeenCalledWith({
      stateHash: expectedStateHash,
      nonceHash: expectedNonceHash,
      codeVerifier: "raw-code-verifier-003",
      cookieBindingHash: expectedCookieHash,
      redirectPath: "/passport?tab=1",
      ttlSeconds: 600,
    });

    expect(cryptoService.createPkceCodeChallenge).toHaveBeenCalledWith(
      "raw-code-verifier-003",
    );
    expect(googleOAuthClient.buildAuthorizationUrl).toHaveBeenCalledWith({
      state: "raw-state-token-001",
      nonce: "raw-nonce-token-002",
      codeChallenge: expectedCodeChallenge,
    });

    expect(result).toEqual({
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?mock=1",
      stateCookieValue: "raw-cookie-binding-004",
      stateCookieMaxAgeSeconds: 600,
    });
  });

  it("rejects open redirect targets and sets redirectPath to null", async () => {
    await useCase.execute({ redirectPath: "https://evil.example/phish" });
    expect(oauthStateStore.storeState).toHaveBeenCalledWith(
      expect.objectContaining({ redirectPath: null }),
    );

    await useCase.execute({ redirectPath: "//evil.example/phish" });
    expect(oauthStateStore.storeState).toHaveBeenLastCalledWith(
      expect.objectContaining({ redirectPath: null }),
    );
  });
});
