import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { randomUUID, timingSafeEqual } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../src/application/interfaces/email-sender.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
  type VerifyAndReserveOtpStatus,
} from "../src/application/interfaces/verification-store.interface";
import { AccountStatus } from "../src/domain/enums/account-status.enum";
import { UserRole } from "../src/domain/enums/user-role.enum";
import {
  USER_REPOSITORY,
  type ActivatePendingUserOutcome,
  type IUserRepository,
} from "../src/domain/repositories/user.repository.interface";

interface InMemoryUser {
  userId: string;
  email: string;
  passwordHash: string;
  userName: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

interface InMemoryOtpRecord {
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  cooldownUntil: number;
  expiresAt: number;
  consumed: boolean;
}

interface InMemoryVerificationTokenRecord {
  userId: string;
  expiresAt: number;
}

interface VerificationStatusResponseBody {
  success: true;
  data: {
    status: string;
    isVerified: boolean;
    emailVerifiedAt: string | null;
    resendAvailableAt: string | null;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/auth/verification-status (e2e)", () => {
  let app: INestApplication<App>;
  let usersById: Map<string, InMemoryUser>;
  let usersByEmail: Map<string, InMemoryUser>;
  let otpByUserId: Map<string, InMemoryOtpRecord>;
  let tokenByHash: Map<string, InMemoryVerificationTokenRecord>;
  let lockByUserId: Map<string, string>;
  let sentOtpsByEmail: Map<string, string>;
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  beforeEach(async () => {
    usersById = new Map();
    usersByEmail = new Map();
    otpByUserId = new Map();
    tokenByHash = new Map();
    lockByUserId = new Map();
    sentOtpsByEmail = new Map();

    userRepository = {
      findById: jest.fn(),
      existsByEmail: jest.fn(async (email: string) =>
        Promise.resolve(usersByEmail.has(email)),
      ),
      existsByUserName: jest.fn(async (userName: string) =>
        Promise.resolve(
          Array.from(usersByEmail.values()).some(
            (u) => u.userName === userName,
          ),
        ),
      ),
      createPendingUserWithProfile: jest.fn(async (input) => {
        const userId = randomUUID();
        const created: InMemoryUser = {
          userId,
          email: input.email,
          passwordHash: input.passwordHash,
          userName: input.userName,
          displayName: input.displayName,
          role: UserRole.USER,
          status: AccountStatus.PENDING_VERIFICATION,
          emailVerifiedAt: null,
        };
        usersById.set(userId, created);
        usersByEmail.set(input.email, created);
        return Promise.resolve({
          userId,
          email: created.email,
          role: created.role,
          status: created.status,
          userName: created.userName,
          displayName: created.displayName,
        });
      }),
      findForVerificationByEmail: jest.fn(async (email: string) => {
        const found = usersByEmail.get(email);
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          displayName: found.displayName,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForVerificationById: jest.fn(async (userId: string) => {
        const found = usersById.get(userId);
        if (!found) return Promise.resolve(null);
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          displayName: found.displayName,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForLoginByEmail: jest.fn(),
      findForSessionById: jest.fn(),
      findForPasswordResetByEmail: jest.fn(),
      findForPasswordResetById: jest.fn(),
      updatePasswordHash: jest.fn(),
      activatePendingUser: jest.fn(
        async (
          userId: string,
          verifiedAt: Date,
        ): Promise<ActivatePendingUserOutcome> => {
          const found = usersById.get(userId);
          if (!found) return Promise.resolve({ status: "NOT_FOUND" });
          if (found.status !== AccountStatus.PENDING_VERIFICATION) {
            return Promise.resolve({
              status:
                found.status === AccountStatus.ACTIVE
                  ? "ALREADY_ACTIVE"
                  : found.status === AccountStatus.BLOCKED
                    ? "BLOCKED"
                    : "INACTIVE",
              user: {
                userId: found.userId,
                email: found.email,
                displayName: found.displayName,
                status: found.status,
                emailVerifiedAt: found.emailVerifiedAt,
              },
            });
          }

          found.status = AccountStatus.ACTIVE;
          found.emailVerifiedAt = verifiedAt;
          return Promise.resolve({
            status: "ACTIVATED",
            user: {
              userId: found.userId,
              email: found.email,
              displayName: found.displayName,
              status: found.status,
              emailVerifiedAt: found.emailVerifiedAt,
            },
          });
        },
      ),
    };

    verificationStore = {
      storePendingVerification: jest.fn(async (input) => {
        const now = Date.now();
        otpByUserId.set(input.userId, {
          otpHash: input.otpHash,
          attempts: 0,
          maxAttempts: input.maxAttempts,
          cooldownUntil: now + input.resendCooldownSeconds * 1000,
          expiresAt: now + input.otpTtlSeconds * 1000,
          consumed: false,
        });
        tokenByHash.set(input.verificationTokenHash, {
          userId: input.userId,
          expiresAt: now + input.otpTtlSeconds * 1000,
        });
        return Promise.resolve();
      }),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
      verifyAndReserveOtp: jest.fn(
        async (input): Promise<VerifyAndReserveOtpStatus> => {
          const record = otpByUserId.get(input.userId);
          if (!record) return Promise.resolve("MISSING");
          if (record.consumed) return Promise.resolve("CONSUMED");
          if (record.expiresAt <= Date.now()) return Promise.resolve("EXPIRED");
          if (record.attempts >= record.maxAttempts || record.otpHash === "") {
            return Promise.resolve("LIMIT_EXCEEDED");
          }
          if (lockByUserId.has(input.userId)) {
            return Promise.resolve("IN_PROGRESS");
          }

          const storedBuf = Buffer.from(record.otpHash, "utf8");
          const submittedBuf = Buffer.from(input.submittedOtpHash, "utf8");
          const matches =
            storedBuf.length === submittedBuf.length &&
            timingSafeEqual(storedBuf, submittedBuf);
          if (!matches) {
            record.attempts += 1;
            return Promise.resolve("MISMATCH");
          }

          lockByUserId.set(input.userId, input.lockToken);
          return Promise.resolve("RESERVED");
        },
      ),
      consumeVerifiedOtp: jest.fn(async (userId: string, lockToken: string) => {
        const record = otpByUserId.get(userId);
        if (record) {
          record.consumed = true;
          record.otpHash = "";
        }
        if (lockByUserId.get(userId) === lockToken) {
          lockByUserId.delete(userId);
        }
        return Promise.resolve();
      }),
      releaseOtpReservation: jest.fn(
        async (userId: string, lockToken: string) => {
          if (lockByUserId.get(userId) === lockToken) {
            lockByUserId.delete(userId);
          }
          return Promise.resolve();
        },
      ),
      issueResendOtp: jest.fn(),
      rollbackResendOtp: jest.fn(),
      getVerificationStatusToken: jest.fn(async (tokenHash: string) => {
        const tokenRecord = tokenByHash.get(tokenHash);
        if (!tokenRecord || tokenRecord.expiresAt <= Date.now()) {
          return Promise.resolve(null);
        }

        const otpRecord = otpByUserId.get(tokenRecord.userId);
        return Promise.resolve({
          userId: tokenRecord.userId,
          resendCooldownUntilMs: otpRecord ? otpRecord.cooldownUntil : null,
        });
      }),
      consumeVerificationStatusToken: jest.fn(async (tokenHash: string) => {
        const tokenRecord = tokenByHash.get(tokenHash);
        if (!tokenRecord) {
          return Promise.resolve(false);
        }
        tokenByHash.delete(tokenHash);
        return Promise.resolve(true);
      }),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn(async (input) => {
        sentOtpsByEmail.set(input.email, input.otp);
        return Promise.resolve();
      }),
      sendPasswordReset: jest.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => {
          if (key === "OTP_HMAC_SECRET") return "test-otp-hmac-secret";
          if (key === "NODE_ENV") return "test";
          return undefined;
        },
      })
      .overrideProvider(USER_REPOSITORY)
      .useValue(userRepository)
      .overrideProvider(VERIFICATION_STORE)
      .useValue(verificationStore)
      .overrideProvider(EMAIL_SENDER)
      .useValue(emailSender)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const registerSampleUser = async (email: string, userName: string) => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "StrongPassword!123",
        userName,
        displayName: "Rahul Menon",
      })
      .expect(201);

    const body = res.body as {
      data: { userId: string; email: string; verificationToken: string };
    };
    return {
      userId: body.data.userId,
      email: body.data.email,
      verificationToken: body.data.verificationToken,
      otp: sentOtpsByEmail.get(body.data.email)!,
    };
  };

  it("checks PENDING_VERIFICATION status before verify, consumes single-use token, and preserves OTP", async () => {
    const user1 = await registerSampleUser("pending1@example.com", "pending_1");

    const firstCheck = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user1.verificationToken })
      .expect(200);

    const statusBody = firstCheck.body as VerificationStatusResponseBody;
    expect(statusBody.success).toBe(true);
    expect(statusBody.data.status).toBe("PENDING_VERIFICATION");
    expect(statusBody.data.isVerified).toBe(false);
    expect(statusBody.data.emailVerifiedAt).toBeNull();
    expect(typeof statusBody.data.resendAvailableAt).toBe("string");
    expect(typeof statusBody.meta.requestId).toBe("string");
    expect(firstCheck.headers["set-cookie"]).toBeUndefined();

    // OTP record must remain untouched so user can verify afterwards
    expect(otpByUserId.get(user1.userId)?.consumed).toBe(false);
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: user1.email, otp: user1.otp })
      .expect(200);

    // Reusing the same single-use verificationToken must fail with 401
    const replayCheck = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user1.verificationToken })
      .expect(401);
    expect((replayCheck.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("reflects authoritative PostgreSQL ACTIVE status after email verification", async () => {
    const user2 = await registerSampleUser(
      "verified2@example.com",
      "verified_2",
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: user2.email, otp: user2.otp })
      .expect(200);

    const statusAfterVerify = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user2.verificationToken })
      .expect(200);

    const body = statusAfterVerify.body as VerificationStatusResponseBody;
    expect(body.data.status).toBe("ACTIVE");
    expect(body.data.isVerified).toBe(true);
    expect(typeof body.data.emailVerifiedAt).toBe("string");
    expect(body.data.resendAvailableAt).toBeNull();
    expect(statusAfterVerify.headers["set-cookie"]).toBeUndefined();
  });

  it("handles concurrent status requests atomically so token works at most once", async () => {
    const reg = await registerSampleUser("conc@example.com", "conc_1");

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/verification-status")
        .send({ verificationToken: reg.verificationToken }),
      request(app.getHttpServer())
        .post("/api/v1/auth/verification-status")
        .send({ verificationToken: reg.verificationToken }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it("rejects invalid, expired, and missing-user tokens with uniform 401 VERIFICATION_TOKEN_INVALID and missing body with 400", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({})
      .expect(400);

    const invalidRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: "unknown_invalid_token_123456" })
      .expect(401);
    expect((invalidRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const expiredUser = await registerSampleUser("exp@example.com", "exp_1");
    for (const entry of tokenByHash.values()) {
      entry.expiresAt = Date.now() - 1000;
    }
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: expiredUser.verificationToken })
      .expect(401);
    expect((expiredRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const missingDbUser = await registerSampleUser(
      "nodb@example.com",
      "nodb_1",
    );
    usersById.delete(missingDbUser.userId);
    const missingUserRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: missingDbUser.verificationToken })
      .expect(401);
    expect((missingUserRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("preserves token across PostgreSQL failure so retry succeeds, then rejects subsequent reuse", async () => {
    const reg = await registerSampleUser("dbretry@example.com", "dbretry_1");

    userRepository.findForVerificationById.mockRejectedValueOnce(
      new Error("Temporary PostgreSQL connection error"),
    );

    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(500);
    expect((dbFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );

    // Retry must succeed because the token was preserved on DB failure
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(200);
    expect((retryRes.body as VerificationStatusResponseBody).data.status).toBe(
      "PENDING_VERIFICATION",
    );

    // Replay after successful retry must return 401
    await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(401);
  });
});
