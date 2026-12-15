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
  type IssueResendOtpOutcome,
  type IVerificationStore,
  type RollbackResendOtpStatus,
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
  issuanceId?: string;
}

interface InMemoryHourlyQuota {
  count: number;
  expiresAt: number;
}

interface ResendSuccessBody {
  success: true;
  data: {
    otpSent: boolean;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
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
    details?: Record<string, unknown>;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("POST /api/v1/auth/resend-otp (e2e)", () => {
  let app: INestApplication<App>;
  let usersByEmail: Map<string, InMemoryUser>;
  let otpByUserId: Map<string, InMemoryOtpRecord>;
  let resendQuotaByUserId: Map<string, InMemoryHourlyQuota>;
  let lockByUserId: Map<string, string>;
  let sentOtpsByEmail: Map<string, string[]>;
  let userRepository: jest.Mocked<IUserRepository>;
  let verificationStore: jest.Mocked<IVerificationStore>;
  let emailSender: jest.Mocked<IEmailSender>;

  beforeEach(async () => {
    usersByEmail = new Map();
    otpByUserId = new Map();
    resendQuotaByUserId = new Map();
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
          displayName: found.displayName,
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
        return Promise.resolve();
      }),
      clearResendCooldown: jest.fn(async (userId: string) => {
        const record = otpByUserId.get(userId);
        if (record) {
          record.cooldownUntil = 0;
        }
        return Promise.resolve();
      }),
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
      issueResendOtp: jest.fn(async (input): Promise<IssueResendOtpOutcome> => {
        if (lockByUserId.has(input.userId)) {
          return Promise.resolve({ status: "IN_PROGRESS" });
        }

        const now = Date.now();
        const existing = otpByUserId.get(input.userId);
        if (existing) {
          if (existing.consumed) {
            return Promise.resolve({ status: "CONSUMED" });
          }
          if (existing.cooldownUntil > now) {
            const retryAfterSeconds = Math.max(
              1,
              Math.ceil((existing.cooldownUntil - now) / 1000),
            );
            return Promise.resolve({
              status: "COOLDOWN_ACTIVE",
              retryAfterSeconds,
            });
          }
        }

        let quota = resendQuotaByUserId.get(input.userId);
        if (quota && quota.expiresAt <= now) {
          resendQuotaByUserId.delete(input.userId);
          quota = undefined;
        }

        if (quota && quota.count >= input.maxResendsPerHour) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((quota.expiresAt - now) / 1000),
          );
          return Promise.resolve({
            status: "HOURLY_LIMIT_EXCEEDED",
            retryAfterSeconds,
          });
        }

        if (!quota) {
          resendQuotaByUserId.set(input.userId, {
            count: 1,
            expiresAt: now + input.hourlyWindowSeconds * 1000,
          });
        } else {
          quota.count += 1;
        }

        otpByUserId.set(input.userId, {
          otpHash: input.otpHash,
          attempts: 0,
          maxAttempts: input.maxAttempts,
          cooldownUntil: now + input.resendCooldownSeconds * 1000,
          expiresAt: now + input.otpTtlSeconds * 1000,
          consumed: false,
          issuanceId: input.issuanceId,
        });

        return Promise.resolve({ status: "ISSUED" });
      }),
      rollbackResendOtp: jest.fn(
        async (
          userId: string,
          expectedOtpHash: string,
          expectedIssuanceId: string,
        ): Promise<RollbackResendOtpStatus> => {
          const record = otpByUserId.get(userId);
          if (!record) return Promise.resolve("NO_RECORD");
          if (
            record.issuanceId !== expectedIssuanceId ||
            record.otpHash !== expectedOtpHash
          ) {
            return Promise.resolve("MISMATCHED_ISSUANCE");
          }
          if (record.consumed) return Promise.resolve("ALREADY_CONSUMED");

          record.cooldownUntil = 0;
          const quota = resendQuotaByUserId.get(userId);
          if (quota) {
            if (quota.count <= 1) {
              resendQuotaByUserId.delete(userId);
            } else {
              quota.count -= 1;
            }
          }
          return Promise.resolve("ROLLED_BACK");
        },
      ),
      getVerificationStatusToken: jest.fn(),
      consumeVerificationStatusToken: jest.fn(),
    };

    emailSender = {
      sendRegistrationOtp: jest.fn(async (input) => {
        const list = sentOtpsByEmail.get(input.email) ?? [];
        list.push(input.otp);
        sentOtpsByEmail.set(input.email, list);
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

  const registerUser = async (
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
    const body = res.body as { data: { userId: string; email: string } };
    const otps = sentOtpsByEmail.get(email) ?? [];
    return {
      userId: body.data.userId,
      email: body.data.email,
      initialOtp: otps[0],
    };
  };

  it("1-3. register -> cooldown expires -> resend invalidates old OTP and new OTP verifies account", async () => {
    const reg = await registerUser();

    otpByUserId.get(reg.userId)!.cooldownUntil = Date.now() - 1000;

    const resendRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "  PLAYER@EXAMPLE.COM " })
      .expect(200);

    const resendBody = resendRes.body as ResendSuccessBody;
    expect(resendBody.success).toBe(true);
    expect(resendBody.data).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });

    const newOtp = sentOtpsByEmail.get(reg.email)?.[1];
    expect(newOtp).toMatch(/^\d{6}$/);

    // Old OTP must fail immediately after resend replacement
    const oldOtpRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: reg.initialOtp })
      .expect(400);
    expect((oldOtpRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_INVALID_OR_EXPIRED",
    );

    // New OTP activates account
    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: newOtp })
      .expect(200);
    expect((verifyRes.body as { data: { status: string } }).data.status).toBe(
      "ACTIVE",
    );
  });

  it("4. resets failed verification attempts back to zero after resend", async () => {
    const reg = await registerUser();

    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: reg.email, otp: "000000" })
        .expect(400);
    }
    expect(otpByUserId.get(reg.userId)?.attempts).toBe(4);

    otpByUserId.get(reg.userId)!.cooldownUntil = 0;
    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(200);

    expect(otpByUserId.get(reg.userId)?.attempts).toBe(0);

    // Full 5 wrong attempts remain possible on the newly issued OTP
    for (let i = 0; i < 4; i += 1) {
      await request(app.getHttpServer())
        .post("/api/v1/auth/verify-email")
        .send({ email: reg.email, otp: "000000" })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: reg.email, otp: "000000" })
      .expect(429);
  });

  it("5-6. enforces 60s cooldown and 5-per-hour resend cap without resetting quota TTL", async () => {
    const reg = await registerUser();

    const withinCooldownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(429);
    expect((withinCooldownRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_RESEND_COOLDOWN",
    );

    let firstQuotaExpiry = 0;
    for (let i = 1; i <= 5; i += 1) {
      otpByUserId.get(reg.userId)!.cooldownUntil = 0;
      await request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email })
        .expect(200);

      if (i === 1) {
        firstQuotaExpiry = resendQuotaByUserId.get(reg.userId)!.expiresAt;
      } else {
        expect(resendQuotaByUserId.get(reg.userId)!.expiresAt).toBe(
          firstQuotaExpiry,
        );
      }
    }

    otpByUserId.get(reg.userId)!.cooldownUntil = 0;
    const sixthRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(429);
    expect((sixthRes.body as ErrorResponseBody).error.code).toBe(
      "OTP_RESEND_COOLDOWN",
    );
  });

  it("7. handles concurrent resend requests atomically so only one succeeds", async () => {
    const reg = await registerUser();
    otpByUserId.get(reg.userId)!.cooldownUntil = 0;

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email }),
      request(app.getHttpServer())
        .post("/api/v1/auth/resend-otp")
        .send({ email: reg.email }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 429]);
    expect(resendQuotaByUserId.get(reg.userId)?.count).toBe(1);
  });

  it("8. recovers pending account created when registration failed to store Redis OTP", async () => {
    verificationStore.storePendingVerification.mockRejectedValueOnce(
      new Error("Redis outage during registration"),
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        email: "recover@example.com",
        password: "StrongPassword!123",
        userName: "recover_1",
        displayName: "Recover User",
      })
      .expect(503);

    expect(usersByEmail.get("recover@example.com")?.status).toBe(
      AccountStatus.PENDING_VERIFICATION,
    );

    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "recover@example.com" })
      .expect(200);

    const recoveredOtp = sentOtpsByEmail.get("recover@example.com")?.[0];
    expect(recoveredOtp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: "recover@example.com", otp: recoveredOtp })
      .expect(200);
    expect((verifyRes.body as { data: { status: string } }).data.status).toBe(
      "ACTIVE",
    );
  });

  it("returns generic anti-enumeration 200 for unknown email and rolls back on 503 SMTP outage", async () => {
    const unknownRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: "nonexistent@example.com" })
      .expect(200);
    expect((unknownRes.body as ResendSuccessBody).data).toEqual({
      otpSent: true,
      otpExpiresInSeconds: 600,
      resendCooldownSeconds: 60,
    });
    expect(emailSender.sendRegistrationOtp).not.toHaveBeenCalled();

    const reg = await registerUser("smtpfail@example.com", "smtp_1");
    otpByUserId.get(reg.userId)!.cooldownUntil = 0;

    emailSender.sendRegistrationOtp.mockRejectedValueOnce(
      new Error("Brevo SMTP socket timeout"),
    );

    const smtpFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(503);

    const failBody = smtpFailRes.body as ErrorResponseBody;
    expect(failBody.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(JSON.stringify(failBody)).not.toContain("Brevo");
    expect(otpByUserId.get(reg.userId)?.cooldownUntil).toBe(0);
    expect(resendQuotaByUserId.has(reg.userId)).toBe(false);

    // User can retry immediately without penalty
    await request(app.getHttpServer())
      .post("/api/v1/auth/resend-otp")
      .send({ email: reg.email })
      .expect(200);
  });
});
