import { timingSafeEqual } from "node:crypto";
import type {
  IssueResendOtpInput,
  IssueResendOtpOutcome,
  IVerificationStore,
  RollbackResendOtpStatus,
  StorePendingVerificationInput,
  VerificationTokenResolution,
  VerifyAndReserveOtpInput,
  VerifyAndReserveOtpStatus,
} from "../../src/application/interfaces/verification-store.interface";

export interface InMemoryOtpRecord {
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  cooldownUntil: number;
  expiresAt: number;
  consumed: boolean;
  issuanceId?: string;
}

export interface InMemoryHourlyQuota {
  count: number;
  expiresAt: number;
}

export interface InMemoryVerificationTokenRecord {
  userId: string;
  expiresAt: number;
}

const VERIFICATION_TOKEN_TTL_MS = 600_000;

export class InMemoryVerificationStore
  implements jest.Mocked<IVerificationStore>
{
  readonly otpByUserId = new Map<string, InMemoryOtpRecord>();
  readonly lockByUserId = new Map<string, string>();
  readonly resendQuotaByUserId = new Map<string, InMemoryHourlyQuota>();
  readonly tokenByHash = new Map<string, InMemoryVerificationTokenRecord>();

  reset(): void {
    this.otpByUserId.clear();
    this.lockByUserId.clear();
    this.resendQuotaByUserId.clear();
    this.tokenByHash.clear();
  }

  storePendingVerification: jest.MockedFunction<
    IVerificationStore["storePendingVerification"]
  > = jest.fn((input: StorePendingVerificationInput) => {
    const now = Date.now();
    this.otpByUserId.set(input.userId, {
      otpHash: input.otpHash,
      attempts: 0,
      maxAttempts: input.maxAttempts,
      cooldownUntil: now + input.resendCooldownSeconds * 1000,
      expiresAt: now + input.otpTtlSeconds * 1000,
      consumed: false,
    });
    this.tokenByHash.set(input.verificationTokenHash, {
      userId: input.userId,
      expiresAt: now + VERIFICATION_TOKEN_TTL_MS,
    });
    return Promise.resolve();
  });

  clearResendCooldown: jest.MockedFunction<
    IVerificationStore["clearResendCooldown"]
  > = jest.fn((userId: string) => {
    const record = this.otpByUserId.get(userId);
    if (record) {
      record.cooldownUntil = 0;
    }
    return Promise.resolve();
  });

  verifyAndReserveOtp: jest.MockedFunction<
    IVerificationStore["verifyAndReserveOtp"]
  > = jest.fn(
    (input: VerifyAndReserveOtpInput): Promise<VerifyAndReserveOtpStatus> => {
      const record = this.otpByUserId.get(input.userId);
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
      if (this.lockByUserId.has(input.userId)) {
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

      this.lockByUserId.set(input.userId, input.lockToken);
      return Promise.resolve("RESERVED");
    },
  );

  consumeVerifiedOtp: jest.MockedFunction<
    IVerificationStore["consumeVerifiedOtp"]
  > = jest.fn((userId: string, lockToken: string) => {
    const currentLock = this.lockByUserId.get(userId);
    if (currentLock === undefined || currentLock !== lockToken) {
      return Promise.resolve();
    }

    const record = this.otpByUserId.get(userId);
    if (record) {
      record.consumed = true;
      record.otpHash = "";
    }
    this.lockByUserId.delete(userId);
    return Promise.resolve();
  });

  releaseOtpReservation: jest.MockedFunction<
    IVerificationStore["releaseOtpReservation"]
  > = jest.fn((userId: string, lockToken: string) => {
    if (this.lockByUserId.get(userId) === lockToken) {
      this.lockByUserId.delete(userId);
    }
    return Promise.resolve();
  });

  issueResendOtp: jest.MockedFunction<IVerificationStore["issueResendOtp"]> =
    jest.fn((input: IssueResendOtpInput): Promise<IssueResendOtpOutcome> => {
      if (this.lockByUserId.has(input.userId)) {
        return Promise.resolve({ status: "IN_PROGRESS" });
      }

      const now = Date.now();
      const existing = this.otpByUserId.get(input.userId);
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

      let quota = this.resendQuotaByUserId.get(input.userId);
      if (quota && quota.expiresAt <= now) {
        this.resendQuotaByUserId.delete(input.userId);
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
        this.resendQuotaByUserId.set(input.userId, {
          count: 1,
          expiresAt: now + input.hourlyWindowSeconds * 1000,
        });
      } else {
        quota.count += 1;
      }

      this.otpByUserId.set(input.userId, {
        otpHash: input.otpHash,
        attempts: 0,
        maxAttempts: input.maxAttempts,
        cooldownUntil: now + input.resendCooldownSeconds * 1000,
        expiresAt: now + input.otpTtlSeconds * 1000,
        consumed: false,
        issuanceId: input.issuanceId,
      });

      return Promise.resolve({ status: "ISSUED" });
    });

  rollbackResendOtp: jest.MockedFunction<
    IVerificationStore["rollbackResendOtp"]
  > = jest.fn(
    (
      userId: string,
      expectedOtpHash: string,
      expectedIssuanceId: string,
    ): Promise<RollbackResendOtpStatus> => {
      const record = this.otpByUserId.get(userId);
      if (!record) {
        return Promise.resolve("NO_RECORD");
      }
      if (
        record.issuanceId !== expectedIssuanceId ||
        record.otpHash !== expectedOtpHash
      ) {
        return Promise.resolve("MISMATCHED_ISSUANCE");
      }
      if (record.consumed) {
        return Promise.resolve("ALREADY_CONSUMED");
      }

      record.cooldownUntil = 0;
      const quota = this.resendQuotaByUserId.get(userId);
      if (quota) {
        if (quota.count <= 1) {
          this.resendQuotaByUserId.delete(userId);
        } else {
          quota.count -= 1;
        }
      }
      return Promise.resolve("ROLLED_BACK");
    },
  );

  getVerificationStatusToken: jest.MockedFunction<
    IVerificationStore["getVerificationStatusToken"]
  > = jest.fn((tokenHash: string): Promise<VerificationTokenResolution | null> => {
    const tokenRecord = this.tokenByHash.get(tokenHash);
    if (!tokenRecord || tokenRecord.expiresAt <= Date.now()) {
      return Promise.resolve(null);
    }

    const otpRecord = this.otpByUserId.get(tokenRecord.userId);
    return Promise.resolve({
      userId: tokenRecord.userId,
      resendCooldownUntilMs: otpRecord ? otpRecord.cooldownUntil : null,
    });
  });

  consumeVerificationStatusToken: jest.MockedFunction<
    IVerificationStore["consumeVerificationStatusToken"]
  > = jest.fn((tokenHash: string) => {
    const tokenRecord = this.tokenByHash.get(tokenHash);
    if (!tokenRecord) {
      return Promise.resolve(false);
    }
    this.tokenByHash.delete(tokenHash);
    return Promise.resolve(true);
  });

  clearPendingVerification: jest.MockedFunction<
    IVerificationStore["clearPendingVerification"]
  > = jest.fn((userId: string) => {
    this.otpByUserId.delete(userId);
    this.lockByUserId.delete(userId);
    return Promise.resolve();
  });
}
