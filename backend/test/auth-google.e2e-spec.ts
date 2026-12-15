import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import * as argon2 from "argon2";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
  type StoreRefreshSessionInput,
} from "../src/application/interfaces/auth-session-store.interface";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  GOOGLE_OAUTH_CLIENT,
  type IGoogleOAuthClient,
  type VerifiedGoogleIdentity,
} from "../src/application/interfaces/google-oauth-client.interface";
import {
  OAUTH_STATE_STORE,
  type ConsumedGoogleOAuthState,
  type IOAuthStateStore,
  type StoreGoogleOAuthStateInput,
} from "../src/application/interfaces/oauth-state-store.interface";
import {
  PASSWORD_RESET_STORE,
  type IPasswordResetStore,
  type ReservePasswordResetTokenOutcome,
} from "../src/application/interfaces/password-reset-store.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
} from "../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { AuthProvider } from "../src/domain/enums/auth-provider.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  AccountSuspendedException,
  GoogleIdentityAlreadyLinkedException,
} from "../src/domain/exceptions/domain.exception";
import {
  GOOGLE_AUTH_REPOSITORY,
  type CreateGoogleUserInput,
  type GoogleAuthUserRecord,
  type IGoogleAuthRepository,
  type LinkExternalIdentityInput,
} from "../src/domain/repositories/google-auth.repository.interface";
import {
  USER_REPOSITORY,
  type ActivatePendingUserOutcome,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";

interface StoredInMemoryUser {
  userId: string;
  email: string;
  passwordHash: string | null;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
  userName: string;
  displayName: string;
  linkedGoogleSub: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function parseSetCookieHeaders(
  setCookieHeaders: string[] | string | undefined,
): Record<string, string> {
  const cookies: Record<string, string> = {};
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];

  for (const header of list) {
    const firstPart = header.split(";")[0];
    if (!firstPart) continue;
    const eqIndex = firstPart.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = firstPart.slice(0, eqIndex).trim();
    const val = decodeURIComponent(firstPart.slice(eqIndex + 1).trim());
    cookies[name] = val;
  }

  return cookies;
}

describe("Google OAuth Authentication Flow (e2e)", () => {
  const testAccessSecret = "e2e-google-access-secret-min-32-chars-11111";
  const testRefreshSecret = "e2e-google-refresh-secret-min-32-chars-22222";
  const testOtpSecret =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  let app: INestApplication<App>;
  let usersById: Map<string, StoredInMemoryUser>;
  let stateStoreMap: Map<string, StoreGoogleOAuthStateInput>;
  let refreshFamilies: Map<string, Map<string, StoreRefreshSessionInput>>;
  let resetTokensByHash: Map<string, { userId: string; status: string }>;
  let otpByUserId: Map<string, { otpHash: string; consumed: boolean }>;
  let sentResetTokens: string[];
  let mockedGoogleIdentity: VerifiedGoogleIdentity;
  let lastRedirectNonce: string | null;
  let beforeGoogleCallbackHook: (() => Promise<void>) | null;

  beforeEach(async () => {
    usersById = new Map();
    stateStoreMap = new Map();
    refreshFamilies = new Map();
    resetTokensByHash = new Map();
    otpByUserId = new Map();
    sentResetTokens = [];
    lastRedirectNonce = null;
    beforeGoogleCallbackHook = null;

    mockedGoogleIdentity = {
      providerUserId: "google-sub-default",
      email: "rahul@example.com",
      emailVerified: true,
      displayName: "Rahul Menon",
      nonce: null,
    };

    const toGoogleRecord = (
      user: StoredInMemoryUser,
    ): GoogleAuthUserRecord => ({
      userId: user.userId,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      erasureRequestedAt: user.erasureRequestedAt,
      erasureScheduledAt: user.erasureScheduledAt,
      erasureCompletedAt: user.erasureCompletedAt,
      userName: user.userName,
      displayName: user.displayName,
      linkedProviderUserId: user.linkedGoogleSub,
    });

    const userRepoMock: jest.Mocked<IUserRepository> &
      jest.Mocked<IGoogleAuthRepository> = {
      findById: jest.fn((id: string) => {
        const user = usersById.get(id);
        if (!user) return Promise.resolve(null);
        return Promise.resolve({
          id: user.userId,
          email: user.email,
          role: user.role,
          status: user.status,
          emailVerifiedAt: user.emailVerifiedAt,
          blockedAt: null,
          erasureRequestedAt: user.erasureRequestedAt,
          erasureScheduledAt: user.erasureScheduledAt,
          erasureCancelledAt: null,
          erasureCompletedAt: user.erasureCompletedAt,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          profile: {
            id: `profile-${user.userId}`,
            userId: user.userId,
            userName: user.userName,
            displayName: user.displayName,
            phoneNo: null,
            dateOfBirth: null,
            profileImage: null,
            bio: null,
            location: null,
            showOnlineStatus: true,
            lastSeenAt: null,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
          },
        });
      }),
      existsByEmail: jest.fn((email: string) =>
        Promise.resolve(
          Array.from(usersById.values()).some((u) => u.email === email),
        ),
      ),
      existsByUserName: jest.fn((userName: string) =>
        Promise.resolve(
          Array.from(usersById.values()).some((u) => u.userName === userName),
        ),
      ),
      createPendingUserWithProfile: jest.fn(),
      findForVerificationByEmail: jest.fn((email: string) => {
        const user = Array.from(usersById.values()).find(
          (u) => u.email === email,
        );
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                displayName: user.displayName,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              }
            : null,
        );
      }),
      findForVerificationById: jest.fn((userId: string) => {
        const user = usersById.get(userId);
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                displayName: user.displayName,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              }
            : null,
        );
      }),
      findForLoginByEmail: jest.fn((email: string) => {
        const user = Array.from(usersById.values()).find(
          (u) => u.email === email,
        );
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                passwordHash: user.passwordHash,
                role: user.role,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
                erasureRequestedAt: user.erasureRequestedAt,
                erasureScheduledAt: user.erasureScheduledAt,
                erasureCompletedAt: user.erasureCompletedAt,
                userName: user.userName,
                displayName: user.displayName,
              }
            : null,
        );
      }),
      findForSessionById: jest.fn((userId: string) => {
        const user = usersById.get(userId);
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                role: user.role,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              }
            : null,
        );
      }),
      findForPasswordResetByEmail: jest.fn((email: string) => {
        const user = Array.from(usersById.values()).find(
          (u) => u.email === email,
        );
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                displayName: user.displayName,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              }
            : null,
        );
      }),
      findForPasswordResetById: jest.fn((userId: string) => {
        const user = usersById.get(userId);
        return Promise.resolve(
          user
            ? {
                userId: user.userId,
                email: user.email,
                displayName: user.displayName,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              }
            : null,
        );
      }),
      updatePasswordHash: jest.fn((userId: string, hash: string) => {
        const user = usersById.get(userId);
        if (!user || user.status !== AccountStatus.ACTIVE) {
          return Promise.resolve(false);
        }
        user.passwordHash = hash;
        return Promise.resolve(true);
      }),
      activatePendingUser: jest.fn(
        (
          userId: string,
          verifiedAt: Date,
        ): Promise<ActivatePendingUserOutcome> => {
          const user = usersById.get(userId);
          if (!user) return Promise.resolve({ status: "NOT_FOUND" });
          if (user.status === AccountStatus.ACTIVE) {
            return Promise.resolve({
              status: "ALREADY_ACTIVE",
              user: {
                userId: user.userId,
                email: user.email,
                status: user.status,
                emailVerifiedAt: user.emailVerifiedAt,
              },
            });
          }
          user.status = AccountStatus.ACTIVE;
          user.emailVerifiedAt = verifiedAt;
          return Promise.resolve({
            status: "ACTIVATED",
            user: {
              userId: user.userId,
              email: user.email,
              status: user.status,
              emailVerifiedAt: user.emailVerifiedAt,
            },
          });
        },
      ),
      findByExternalIdentity: jest.fn(
        (_provider: AuthProvider, providerUserId: string) => {
          const user = Array.from(usersById.values()).find(
            (u) => u.linkedGoogleSub === providerUserId,
          );
          return Promise.resolve(user ? toGoogleRecord(user) : null);
        },
      ),
      findForGoogleAuthByEmail: jest.fn(
        (_provider: AuthProvider, email: string) => {
          const user = Array.from(usersById.values()).find(
            (u) => u.email === email,
          );
          return Promise.resolve(user ? toGoogleRecord(user) : null);
        },
      ),
      createGoogleUserWithProfile: jest.fn((input: CreateGoogleUserInput) => {
        const takenNames = new Set(
          Array.from(usersById.values()).map((u) => u.userName),
        );
        const chosenUserName =
          input.userNameCandidates.find((c) => !takenNames.has(c)) ??
          `player_${randomUUID().slice(0, 6)}`;

        const created: StoredInMemoryUser = {
          userId: randomUUID(),
          email: input.email,
          passwordHash: null,
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: input.emailVerifiedAt,
          erasureRequestedAt: null,
          erasureScheduledAt: null,
          erasureCompletedAt: null,
          userName: chosenUserName,
          displayName: input.displayName,
          linkedGoogleSub: input.providerUserId,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        usersById.set(created.userId, created);
        return Promise.resolve({
          user: toGoogleRecord(created),
          createdNewUser: true,
          promotedFromPending: false,
        });
      }),
      linkExternalIdentity: jest.fn((input: LinkExternalIdentityInput) => {
        const user = usersById.get(input.userId);
        if (!user) return Promise.reject(new Error("User missing"));
        if (user.status === AccountStatus.BLOCKED) {
          return Promise.reject(new AccountSuspendedException());
        }
        if (
          user.linkedGoogleSub &&
          user.linkedGoogleSub !== input.providerUserId
        ) {
          return Promise.reject(new GoogleIdentityAlreadyLinkedException());
        }
        const alreadySubOwner = Array.from(usersById.values()).find(
          (u) =>
            u.linkedGoogleSub === input.providerUserId &&
            u.userId !== input.userId,
        );
        if (alreadySubOwner) {
          return Promise.reject(new GoogleIdentityAlreadyLinkedException());
        }

        let promotedFromPending = false;
        if (user.status === AccountStatus.PENDING_VERIFICATION) {
          user.status = AccountStatus.ACTIVE;
          user.emailVerifiedAt = input.emailVerifiedAt;
          user.passwordHash = null;
          promotedFromPending = true;
        }
        user.linkedGoogleSub = input.providerUserId;
        return Promise.resolve({
          user: toGoogleRecord(user),
          promotedFromPending,
        });
      }),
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

    const verificationStoreMock: IVerificationStore = {
      storePendingVerification: jest.fn(),
      clearResendCooldown: jest.fn(),
      verifyAndReserveOtp: jest.fn((input) => {
        const otp = otpByUserId.get(input.userId);
        if (!otp) return Promise.resolve("MISSING");
        if (otp.consumed) return Promise.resolve("CONSUMED");
        const left = Buffer.from(otp.otpHash, "utf8");
        const right = Buffer.from(input.submittedOtpHash, "utf8");
        if (left.length !== right.length || !timingSafeEqual(left, right)) {
          return Promise.resolve("MISMATCH");
        }
        return Promise.resolve("RESERVED");
      }),
      consumeVerifiedOtp: jest.fn((userId: string) => {
        const otp = otpByUserId.get(userId);
        if (otp) otp.consumed = true;
        return Promise.resolve();
      }),
      releaseOtpReservation: jest.fn(),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
      clearPendingVerification: jest.fn((userId: string) => {
        otpByUserId.delete(userId);
        return Promise.resolve();
      }),
    };

    const authSessionStoreMock: jest.Mocked<IAuthSessionStore> = {
      storeRefreshSession: jest.fn((input: StoreRefreshSessionInput) => {
        let userFamilies = refreshFamilies.get(input.userId);
        if (!userFamilies) {
          userFamilies = new Map();
          refreshFamilies.set(input.userId, userFamilies);
        }
        userFamilies.set(input.familyId, input);
        return Promise.resolve("STORED" as const);
      }),
      rotateRefreshSession: jest.fn((input) => {
        const family = refreshFamilies.get(input.userId)?.get(input.familyId);
        if (!family) return Promise.resolve("MISSING" as const);
        if (family.refreshTokenHash !== input.currentRefreshTokenHash) {
          return Promise.resolve("REUSE_DETECTED" as const);
        }
        family.refreshTokenHash = input.newRefreshTokenHash;
        return Promise.resolve("ROTATED" as const);
      }),
      revokeRefreshSessionFamily: jest.fn((userId, familyId) => {
        refreshFamilies.get(userId)?.delete(familyId);
        return Promise.resolve();
      }),
      revokeAllUserSessions: jest.fn((input) => {
        refreshFamilies.delete(input.userId);
        return Promise.resolve();
      }),
      isUserRevoked: jest.fn().mockResolvedValue(false),
      getUserRevocationTimestamp: jest.fn().mockResolvedValue(null),
    };

    const passwordResetStoreMock: IPasswordResetStore = {
      checkAndRecordCooldown: jest.fn().mockResolvedValue({ status: "ALLOWED" }),
      issueResetToken: jest.fn((input) => {
        resetTokensByHash.set(input.tokenHash, {
          userId: input.userId,
          status: "PENDING",
        });
        return Promise.resolve();
      }),
      rollbackIssuedToken: jest.fn(),
      reserveResetToken: jest.fn(
        (input): Promise<ReservePasswordResetTokenOutcome> => {
          const rec = resetTokensByHash.get(input.tokenHash);
          if (!rec || rec.status !== "PENDING") {
            return Promise.resolve({ status: "MISSING" });
          }
          return Promise.resolve({ status: "RESERVED", userId: rec.userId });
        },
      ),
      confirmResetTokenReservation: jest.fn().mockResolvedValue(true),
      consumeResetToken: jest.fn((tokenHash: string) => {
        const rec = resetTokensByHash.get(tokenHash);
        if (rec) rec.status = "CONSUMED";
        return Promise.resolve(true);
      }),
      releaseResetTokenReservation: jest.fn(),
    };

    const emailSenderMock: jest.Mocked<IEmailSender> = {
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn((input) => {
        const hash = new URL(input.resetUrl).hash.replace(/^#/, "");
        const token = new URLSearchParams(hash).get("token");
        if (token) sentResetTokens.push(token);
        return Promise.resolve();
      }),
    };

    const configMock = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          NODE_ENV: "test",
          FRONTEND_ORIGIN: "http://localhost:5173",
          JWT_ACCESS_SECRET: testAccessSecret,
          JWT_REFRESH_SECRET: testRefreshSecret,
          OTP_HMAC_SECRET: testOtpSecret,
          JWT_ACCESS_EXPIRES_IN: "15m",
          JWT_REFRESH_EXPIRES_IN: "7d",
        };
        return values[key];
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(configMock)
      .overrideProvider(USER_REPOSITORY)
      .useValue(userRepoMock)
      .overrideProvider(GOOGLE_AUTH_REPOSITORY)
      .useValue(userRepoMock)
      .overrideProvider(GOOGLE_OAUTH_CLIENT)
      .useValue(googleOAuthClientMock)
      .overrideProvider(OAUTH_STATE_STORE)
      .useValue(oauthStateStoreMock)
      .overrideProvider(VERIFICATION_STORE)
      .useValue(verificationStoreMock)
      .overrideProvider(AUTH_SESSION_STORE)
      .useValue(authSessionStoreMock)
      .overrideProvider(PASSWORD_RESET_STORE)
      .useValue(passwordResetStoreMock)
      .overrideProvider(EMAIL_SENDER)
      .useValue(emailSenderMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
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
      "http://localhost:5173/auth/google/callback?redirect=%2Fpassport",
    );
    const cbCookies = parseSetCookieHeaders(cbRes.headers["set-cookie"]);
    expect(cbCookies["refreshToken"]).toBeTruthy();
    expect(cbCookies["XSRF-TOKEN"]).toBeTruthy();

    const replayRes = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=code-new&state=${state}`)
      .set("Cookie", stateCookieHeader)
      .expect(302);
    expect(replayRes.headers["location"]).toBe(
      "http://localhost:5173/login?oauthError=GOOGLE_STATE_INVALID",
    );

    const refreshRes = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:5173")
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

    expect(sentResetTokens).toHaveLength(1);

    await request(app.getHttpServer())
      .post("/api/v1/auth/reset-password")
      .send({
        token: sentResetTokens[0],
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
    const existingPasswordHash = await argon2.hash("PlayerPass!123", {
      type: argon2.argon2id,
    });
    const existingId = randomUUID();
    usersById.set(existingId, {
      userId: existingId,
      email: "rahul@example.com",
      passwordHash: existingPasswordHash,
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: new Date("2026-12-10T00:00:00.000Z"),
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "rahul_kerala",
      displayName: "Rahul K",
      linkedGoogleSub: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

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
      "http://localhost:5173/login?oauthError=GOOGLE_EMAIL_NOT_VERIFIED",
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
      "http://localhost:5173/auth/google/callback?redirect=%2Fpassport",
    );
    expect(usersById.get(existingId)?.linkedGoogleSub).toBe(
      "google-sub-default",
    );
    expect(usersById.get(existingId)?.userName).toBe("rahul_kerala");
  });

  it("safely promotes pending account when OTP and Google callback race concurrently", async () => {
    const attackerPasswordHash = await argon2.hash("AttackerPass!1", {
      type: argon2.argon2id,
    });
    const pendingId = randomUUID();
    const rawOtp = "482910";
    const otpHash = createHmac("sha256", testOtpSecret)
      .update(rawOtp)
      .digest("hex");

    usersById.set(pendingId, {
      userId: pendingId,
      email: "rahul@example.com",
      passwordHash: attackerPasswordHash,
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "pending_rahul",
      displayName: "Pending Rahul",
      linkedGoogleSub: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    otpByUserId.set(pendingId, { otpHash, consumed: false });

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
      "http://localhost:5173/auth/google/callback?redirect=%2Fpassport",
    );
    expect(verifyEmailResponseStatus).toBe(200);
    expect(usersById.get(pendingId)?.status).toBe(AccountStatus.ACTIVE);
    expect(usersById.get(pendingId)?.linkedGoogleSub).toBe(
      "google-sub-default",
    );
  });

  it("clears untrusted passwordHash when pending account is promoted via Google first, blocking OTP replay and old password", async () => {
    const attackerPasswordHash = await argon2.hash("AttackerPass!1", {
      type: argon2.argon2id,
    });
    const pendingId = randomUUID();
    const rawOtp = "482910";
    const otpHash = createHmac("sha256", testOtpSecret)
      .update(rawOtp)
      .digest("hex");

    usersById.set(pendingId, {
      userId: pendingId,
      email: "rahul@example.com",
      passwordHash: attackerPasswordHash,
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "pending_rahul",
      displayName: "Pending Rahul",
      linkedGoogleSub: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    otpByUserId.set(pendingId, { otpHash, consumed: false });

    const flow = await initiateGoogleFlow();
    await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c-promote&state=${flow.state}`)
      .set("Cookie", flow.stateCookieHeader)
      .expect(302);

    expect(usersById.get(pendingId)?.status).toBe(AccountStatus.ACTIVE);
    expect(usersById.get(pendingId)?.passwordHash).toBeNull();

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
    usersById.set(blockedId, {
      userId: blockedId,
      email: "rahul@example.com",
      passwordHash: null,
      role: UserRole.USER,
      status: AccountStatus.BLOCKED,
      emailVerifiedAt: new Date(),
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "blocked_rahul",
      displayName: "Blocked",
      linkedGoogleSub: "google-sub-default",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const flow = await initiateGoogleFlow();
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/google/callback?code=c-blocked&state=${flow.state}`)
      .set("Cookie", flow.stateCookieHeader)
      .expect(302);

    expect(res.headers["location"]).toBe(
      "http://localhost:5173/login?oauthError=ACCOUNT_SUSPENDED",
    );
  });
});
