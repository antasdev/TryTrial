import { INestApplication } from "@nestjs/common";
import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import {
  GOOGLE_OAUTH_CLIENT,
  type IGoogleOAuthClient,
  type VerifiedGoogleIdentity,
} from "../../src/application/interfaces/google-oauth-client.interface";
import {
  OAUTH_STATE_STORE,
  type ConsumedGoogleOAuthState,
  type IOAuthStateStore,
  type StoreGoogleOAuthStateInput,
} from "../../src/application/interfaces/oauth-state-store.interface";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { GOOGLE_AUTH_REPOSITORY } from "../../src/domain/repositories/google-auth.repository.interface";
import { buildStoredUser, hashTestPassword } from "../factories/user.factory";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import type { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";
import { parseSetCookieHeaders } from "../helpers/cookie.helper";
import {
  createE2eApp,
  E2E_TEST_CONFIG,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

describe("Google OAuth Authentication Flow (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let verificationStore: InMemoryVerificationStore;
  let emailSender: FakeEmailSender;
  let stateStoreMap: Map<string, StoreGoogleOAuthStateInput>;
  let mockedGoogleIdentity: VerifiedGoogleIdentity;
  let lastRedirectNonce: string | null;
  let beforeGoogleCallbackHook: (() => Promise<void>) | null;

  beforeEach(async () => {
    userRepository = new InMemoryUserRepository();
    stateStoreMap = new Map();
    lastRedirectNonce = null;
    beforeGoogleCallbackHook = null;

    mockedGoogleIdentity = {
      providerUserId: "google-sub-default",
      email: "rahul@example.com",
      emailVerified: true,
      displayName: "Rahul Menon",
      nonce: null,
    };

    const googleOAuthClientMock: IGoogleOAuthClient = {
      buildAuthorizationUrl: jest.fn((input) => {
        lastRedirectNonce = input.nonce;
        const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        url.searchParams.set("state", input.state);
        url.searchParams.set("nonce", input.nonce);
        url.searchParams.set("code_challenge", input.codeChallenge);
        url.searchParams.set("code_challenge_method", "S256");
        return url.toString();
      }),
      exchangeCodeAndVerifyIdToken: jest.fn(async () => {
        if (beforeGoogleCallbackHook) {
          await beforeGoogleCallbackHook();
        }
        return {
          ...mockedGoogleIdentity,
          nonce: mockedGoogleIdentity.nonce ?? lastRedirectNonce,
        };
      }),
    };

    const oauthStateStoreMock: jest.Mocked<IOAuthStateStore> = {
      storeState: jest.fn((input: StoreGoogleOAuthStateInput) => {
        stateStoreMap.set(input.stateHash, input);
        return Promise.resolve();
      }),
      consumeState: jest.fn(
        (stateHash: string): Promise<ConsumedGoogleOAuthState | null> => {
          const item = stateStoreMap.get(stateHash);
          if (!item) return Promise.resolve(null);
          stateStoreMap.delete(stateHash);
          return Promise.resolve({
            nonceHash: item.nonceHash,
            codeVerifier: item.codeVerifier,
            cookieBindingHash: item.cookieBindingHash,
            redirectPath: item.redirectPath,
          });
        },
      ),
    };

    const ctx = await createE2eApp({
      userRepository,
      configureBuilder: (builder) =>
        builder
          .overrideProvider(GOOGLE_AUTH_REPOSITORY)
          .useValue(userRepository)
          .overrideProvider(GOOGLE_OAUTH_CLIENT)
          .useValue(googleOAuthClientMock)
          .overrideProvider(OAUTH_STATE_STORE)
          .useValue(oauthStateStoreMock),
    });

    app = ctx.app;
    verificationStore = ctx.verificationStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  async function initiateGoogleFlow(): Promise<{
    state: string;
    stateCookieHeader: string;
  }> {
    const res = await request(app.getHttpServer())
      .get("/api/v1/auth/google?redirect=%2Fpassport")
      .expect(302);

    const location = res.headers["location"];
    const state = new URL(location).searchParams.get("state") as string;
    const cookies = parseSetCookieHeaders(res.headers["set-cookie"]);
    expect(cookies["trytrial_oauth_state"]).toBeTruthy();

    return {
      state,
      stateCookieHeader: `trytrial_oauth_state=${cookies["trytrial_oauth_state"]}`,
    };
  }

  it("completes full Google sign-up -> refresh -> /auth/me -> password recovery for Google-only user", async () => {
    const { state, stateCookieHeader } = await initiateGoogleFlow();

    const cbRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=code-new&state=${state}`)
      .set("Cookie", stateCookieHeader)
      .expect(302);

    expect(cbRes.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/auth/google/callback?redirect=%2Fpassport`,
    );
    const cbCookies = parseSetCookieHeaders(cbRes.headers["set-cookie"]);
    expect(cbCookies["refreshToken"]).toBeTruthy();
    expect(cbCookies["XSRF-TOKEN"]).toBeTruthy();

    const replayRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=code-new&state=${state}`)
      .set("Cookie", stateCookieHeader)
      .expect(302);
    expect(replayRes.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/login?oauthError=GOOGLE_STATE_INVALID`,
    );

    const refreshRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("X-CSRF-Token", cbCookies["XSRF-TOKEN"])
      .set(
        "Cookie",
        `refreshToken=${cbCookies["refreshToken"]}; XSRF-TOKEN=${cbCookies["XSRF-TOKEN"]}`,
      )
      .expect(200);

    const refreshBody = refreshRes.body as { data: { accessToken: string } };
    const accessToken = refreshBody.data.accessToken;

    const meRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200);

    const meBody = meRes.body as {
      data: {
        email: string;
        status: AccountStatus;
        profile: { userName: string; displayName: string };
      };
    };
    expect(meBody.data).toMatchObject({
      email: "rahul@example.com",
      status: AccountStatus.ACTIVE,
      profile: {
        userName: "rahul",
        displayName: "Rahul Menon",
      },
    });

    await request(app.getHttpServer())
      .post("/api/v1/auth/forgot-password")
      .send({ email: "rahul@example.com" })
      .expect(200);

    const resetUrls = emailSender.getResetUrls("rahul@example.com");
    expect(resetUrls).toHaveLength(1);
    const resetToken = new URLSearchParams(
      new URL(resetUrls[0]).hash.replace(/^#/, ""),
    ).get("token");

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({
        token: resetToken,
        newPassword: "StrongPassword!99",
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "rahul@example.com",
        password: "StrongPassword!99",
      })
      .expect(200);

    const loginBody = loginRes.body as { data: { accessToken: string } };
    expect(loginBody.data.accessToken).toBeTruthy();
  });

  it("auto-links verified email/password account (Option A) and rejects unverified Google email", async () => {
    const existingPasswordHash = await hashTestPassword("PlayerPass!123");
    const existingId = randomUUID();
    userRepository.seed(
      buildStoredUser({
        id: existingId,
        email: "rahul@example.com",
        passwordHash: existingPasswordHash,
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T00:00:00.000Z"),
        userName: "rahul_kerala",
        displayName: "Rahul K",
        linkedGoogleSub: null,
      }),
    );

    mockedGoogleIdentity = {
      ...mockedGoogleIdentity,
      emailVerified: false,
    };
    const flow1 = await initiateGoogleFlow();
    const unverifiedRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c1&state=${flow1.state}`)
      .set("Cookie", flow1.stateCookieHeader)
      .expect(302);
    expect(unverifiedRes.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/login?oauthError=GOOGLE_EMAIL_NOT_VERIFIED`,
    );

    mockedGoogleIdentity = {
      ...mockedGoogleIdentity,
      emailVerified: true,
    };
    const flow2 = await initiateGoogleFlow();
    const linkedRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c2&state=${flow2.state}`)
      .set("Cookie", flow2.stateCookieHeader)
      .expect(302);

    expect(linkedRes.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/auth/google/callback?redirect=%2Fpassport`,
    );
    expect(userRepository.getById(existingId)?.linkedGoogleSub).toBe(
      "google-sub-default",
    );
    expect(userRepository.getById(existingId)?.profile?.userName).toBe(
      "rahul_kerala",
    );
  });

  it("safely promotes pending account when OTP and Google callback race concurrently", async () => {
    const attackerPasswordHash = await hashTestPassword("AttackerPass!1");
    const pendingId = randomUUID();
    const rawOtp = "482910";
    const otpHash = createHmac("sha256", E2E_TEST_CONFIG.OTP_HMAC_SECRET)
      .update(rawOtp)
      .digest("hex");

    userRepository.seed(
      buildStoredUser({
        id: pendingId,
        email: "rahul@example.com",
        passwordHash: attackerPasswordHash,
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        userName: "pending_rahul",
        displayName: "Pending Rahul",
        linkedGoogleSub: null,
      }),
    );
    verificationStore.otpByUserId.set(pendingId, {
      otpHash,
      attempts: 0,
      maxAttempts: 5,
      cooldownUntil: 0,
      expiresAt: Date.now() + 600_000,
      consumed: false,
    });

    const flow = await initiateGoogleFlow();

    let verifyEmailResponseStatus = 0;
    beforeGoogleCallbackHook = async () => {
      const otpRes = await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: "rahul@example.com", otp: rawOtp });
      verifyEmailResponseStatus = otpRes.status;
    };

    const googleRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c-race&state=${flow.state}`)
      .set("Cookie", flow.stateCookieHeader)
      .expect(302);

    expect(googleRes.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/auth/google/callback?redirect=%2Fpassport`,
    );
    expect(verifyEmailResponseStatus).toBe(200);
    expect(userRepository.getById(pendingId)?.status).toBe(
      AccountStatus.ACTIVE,
    );
    expect(userRepository.getById(pendingId)?.linkedGoogleSub).toBe(
      "google-sub-default",
    );
  });

  it("clears untrusted passwordHash when pending account is promoted via Google first, blocking OTP replay and old password", async () => {
    const attackerPasswordHash = await hashTestPassword("AttackerPass!1");
    const pendingId = randomUUID();
    const rawOtp = "482910";
    const otpHash = createHmac("sha256", E2E_TEST_CONFIG.OTP_HMAC_SECRET)
      .update(rawOtp)
      .digest("hex");

    userRepository.seed(
      buildStoredUser({
        id: pendingId,
        email: "rahul@example.com",
        passwordHash: attackerPasswordHash,
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        userName: "pending_rahul",
        displayName: "Pending Rahul",
        linkedGoogleSub: null,
      }),
    );
    verificationStore.otpByUserId.set(pendingId, {
      otpHash,
      attempts: 0,
      maxAttempts: 5,
      cooldownUntil: 0,
      expiresAt: Date.now() + 600_000,
      consumed: false,
    });

    const flow = await initiateGoogleFlow();
    await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c-promote&state=${flow.state}`)
      .set("Cookie", flow.stateCookieHeader)
      .expect(302);

    expect(userRepository.getById(pendingId)?.status).toBe(
      AccountStatus.ACTIVE,
    );
    expect(userRepository.getById(pendingId)?.passwordHash).toBeNull();

    await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ email: "rahul@example.com", password: "AttackerPass!1" })
      .expect(401);

    const lateOtpRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "rahul@example.com", otp: rawOtp })
      .expect(409);

    const lateOtpBody = lateOtpRes.body as { error: { code: string } };
    expect(lateOtpBody.error.code).toBe("ACCOUNT_ALREADY_VERIFIED");
  });

  it("rejects BLOCKED account safely", async () => {
    const blockedId = randomUUID();
    userRepository.seed(
      buildStoredUser({
        id: blockedId,
        email: "rahul@example.com",
        passwordHash: null,
        role: UserRole.USER,
        status: AccountStatus.BLOCKED,
        emailVerifiedAt: new Date(),
        userName: "blocked_rahul",
        displayName: "Blocked",
        linkedGoogleSub: "google-sub-default",
      }),
    );

    const flow = await initiateGoogleFlow();
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c-blocked&state=${flow.state}`)
      .set("Cookie", flow.stateCookieHeader)
      .expect(302);

    expect(res.headers["location"]).toBe(
      `${E2E_TRUSTED_ORIGIN}/login?oauthError=ACCOUNT_SUSPENDED`,
    );
  });
});
