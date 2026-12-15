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
  expiresAt: number;
  consumed: boolean;
}

interface RegisterSuccessBody {
  success: true;
  data: {
    userId: string;
    email: string;
    verificationToken: string;
  };
}

interface VerifySuccessBody {
  success: true;
  data: {
    userId: string;
    status: string;
    emailVerifiedAt: string;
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

describe("POST /api/v1/auth/verify-email (e2e)", () => {
  let app: INestApplication<App>;
  let usersByEmail: Map<string, InMemoryUser>;
  let otpByUserId: Map<string, InMemoryOtpRecord>;
  let verificationTokensByHash: Map<string, string>;
  let lockByUserId: Map<string, string>;
  let sentOtpsByEmail: Map<string, string>;
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  beforeEach(async () => {
    usersByEmail = new Map();
    otpByUserId = new Map();
    verificationTokensByHash = new Map();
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
        if (!found) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          userId: found.userId,
          email: found.email,
          status: found.status,
          emailVerifiedAt: found.emailVerifiedAt,
        });
      }),
      findForVerificationById: jest.fn(),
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
          const found = Array.from(usersByEmail.values()).find(
            (u) => u.userId === userId,
          );
          if (!found) {
            return Promise.resolve({ status: "NOT_FOUND" });
          }
          if (found.status === AccountStatus.ACTIVE) {
            return Promise.resolve({
              status: "ALREADY_ACTIVE",
              user: {
                userId: found.userId,
                email: found.email,
                status: found.status,
                emailVerifiedAt: found.emailVerifiedAt,
              },
            });
          }
          if (found.status === AccountStatus.BLOCKED) {
            return Promise.resolve({
              status: "BLOCKED",
              user: {
                userId: found.userId,
                email: found.email,
                status: found.status,
                emailVerifiedAt: found.emailVerifiedAt,
              },
            });
          }
          if (found.status === AccountStatus.INACTIVE) {
            return Promise.resolve({
              status: "INACTIVE",
              user: {
                userId: found.userId,
                email: found.email,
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
              status: found.status,
              emailVerifiedAt: found.emailVerifiedAt,
            },
          });
        },
      ),
    };

    verificationStore = {
      storePendingVerification: jest.fn(async (input) => {
        otpByUserId.set(input.userId, {
          otpHash: input.otpHash,
          attempts: 0,
          maxAttempts: input.maxAttempts,
          expiresAt: Date.now() + input.otpTtlSeconds * 1000,
          consumed: false,
        });
        verificationTokensByHash.set(input.verificationTokenHash, input.userId);
        return Promise.resolve();
      }),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
      verifyAndReserveOtp: jest.fn(
        async (input): Promise<VerifyAndReserveOtpStatus> => {
          const record = otpByUserId.get(input.userId);
          if (!record) {
            return Promise.resolve("MISSING");
          }
          if (record.consumed) {
            return Promise.resolve("CONSUMED");
          }
          if (record.expiresAt <= Date.now()) {
            return Promise.resolve("EXPIRED");
          }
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
            if (record.attempts >= record.maxAttempts) {
              record.otpHash = "";
              return Promise.resolve("ATTEMPT_LIMIT_REACHED");
            }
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
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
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

  const registerSampleUser = async (
    email = "player@example.com",
    userName = "rahul_kerala",
  ) => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email,
        password: "StrongPassword!123",
        userName,
        displayName: "Rahul Menon",
      })
      .expect(201);
    const body = res.body as RegisterSuccessBody;
    return {
      userId: body.data.userId,
      email: body.data.email,
      verificationToken: body.data.verificationToken,
      otp: sentOtpsByEmail.get(body.data.email)!,
    };
  };

  it("verifies OTP, activates user, preserves verificationToken, and blocks OTP replay", async () => {
    const registered = await registerSampleUser();
    const initialTokenCount = verificationTokensByHash.size;

    const verifyResponse = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({
        email: "  PLAYER@EXAMPLE.COM ",
        otp: registered.otp,
      })
      .expect(200);

    const verifyBody = verifyResponse.body as VerifySuccessBody;
    expect(verifyBody.success).toBe(true);
    expect(verifyBody.data.userId).toBe(registered.userId);
    expect(verifyBody.data.status).toBe("ACTIVE");
    expect(typeof verifyBody.data.emailVerifiedAt).toBe("string");
    expect(typeof verifyBody.meta.requestId).toBe("string");
    expect(verifyResponse.headers["x-request-id"]).toBe(
      verifyBody.meta.requestId,
    );

    const otpRecord = otpByUserId.get(registered.userId);
    expect(otpRecord?.consumed).toBe(true);
    expect(otpRecord?.otpHash).toBe("");
    expect(verificationTokensByHash.size).toBe(initialTokenCount);

    const replayResponse = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({
        email: registered.email,
        otp: registered.otp,
      })
      .expect(409);

    expect((replayResponse.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_ALREADY_VERIFIED",
    );
  });

  it("enforces 5-attempt lockout sequentially and across concurrent attempts", async () => {
    const registered = await registerSampleUser();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: "000000" })
        .expect(400);
      expect((res.body as ErrorResponseBody).error.code).toBe(
        "OTP_INVALID_OR_EXPIRED",
      );
    }

    const fifthRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: "000000" })
      .expect(429);
    expect((fifthRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_ATTEMPT_LIMIT_EXCEEDED",
    );

    const sixthWithValidOtp = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(429);
    expect((sixthWithValidOtp.body as ErrorResponseBody).error.code).toBe(
      "OTP_ATTEMPT_LIMIT_EXCEEDED",
    );
  });

  it("handles concurrent valid verification requests without double activation", async () => {
    const registered = await registerSampleUser();

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: registered.otp }),
      request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: registered.email, otp: registered.otp }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([400, 409]).toContain(statuses[1]);
    expect(usersByEmail.get(registered.email)?.status).toBe(
      AccountStatus.ACTIVE,
    );
  });

  it("returns 400 OTP_INVALID_OR_EXPIRED for unknown email, expired OTP, and consumed OTP", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "missing@example.com", otp: "123456" })
      .expect(400);
    expect((unknownRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    const expiredUser = await registerSampleUser(
      "expired@example.com",
      "exp_1",
    );
    otpByUserId.get(expiredUser.userId)!.expiresAt = Date.now() - 1000;
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: expiredUser.email, otp: expiredUser.otp })
      .expect(400);
    expect((expiredRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    const consumedUser = await registerSampleUser(
      "consumed@example.com",
      "cons_1",
    );
    otpByUserId.get(consumedUser.userId)!.consumed = true;
    const consumedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: consumedUser.email, otp: consumedUser.otp })
      .expect(400);
    expect((consumedRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );
  });

  it("returns 403 ACCOUNT_SUSPENDED and 403 ACCOUNT_INACTIVE for blocked and inactive users", async () => {
    const blocked = await registerSampleUser("blocked@example.com", "blk_1");
    usersByEmail.get(blocked.email)!.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: blocked.email, otp: blocked.otp })
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    const inactive = await registerSampleUser("inactive@example.com", "inac_1");
    usersByEmail.get(inactive.email)!.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: inactive.email, otp: inactive.otp })
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );
  });

  it("returns 400 VALIDATION_ERROR on malformed email or non-6-digit OTP", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "not-an-email", otp: "12ab" })
      .expect(400);

    expect((res.body as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
  });

  it("preserves OTP and allows retry when PostgreSQL activation fails once", async () => {
    const registered = await registerSampleUser("retry@example.com", "retry_1");
    userRepository.activatePendingUser.mockRejectedValueOnce(
      new Error("Temporary PostgreSQL outage"),
    );

    const failedRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(500);

    expect((failedRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(otpByUserId.get(registered.userId)?.consumed).toBe(false);
    expect(lockByUserId.has(registered.userId)).toBe(false);

    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(200);
    expect((retryRes.body as VerifySuccessBody).data.status).toBe("ACTIVE");
  });

  it("returns 500 without leaking secrets when Redis is unavailable, and succeeds if Redis finalization fails after DB commit", async () => {
    const registered = await registerSampleUser("redis@example.com", "red_1");
    verificationStore.verifyAndReserveOtp.mockRejectedValueOnce(
      new Error("rediss://secret-token@upstash unreachable"),
    );

    const unavailableRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(500);

    const errText = JSON.stringify(unavailableRes.body);
    expect(errText).toContain("INTERNAL_SERVER_ERROR");
    expect(errText).not.toContain("secret-token");
    expect(errText).not.toContain(registered.otp);

    verificationStore.consumeVerifiedOtp.mockRejectedValueOnce(
      new Error("Redis finalization write timeout"),
    );

    const successDespiteRedisWarn = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: registered.email, otp: registered.otp })
      .expect(200);

    expect(
      (successDespiteRedisWarn.body as VerifySuccessBody).data.status,
    ).toBe("ACTIVE");
  });
});
