export const VERIFICATION_STORE = Symbol("VERIFICATION_STORE");

export interface StorePendingVerificationInput {
  userId: string;
  otpHash: string;
  verificationTokenHash: string;
  otpTtlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
}

export type VerifyAndReserveOtpStatus =
  | "RESERVED"
  | "MISSING"
  | "EXPIRED"
  | "CONSUMED"
  | "MISMATCH"
  | "ATTEMPT_LIMIT_REACHED"
  | "LIMIT_EXCEEDED"
  | "IN_PROGRESS";

export interface VerifyAndReserveOtpInput {
  userId: string;
  submittedOtpHash: string;
  lockToken: string;
  lockTtlMs: number;
}

export interface IssueResendOtpInput {
  userId: string;
  otpHash: string;
  issuanceId: string;
  otpTtlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxResendsPerHour: number;
  hourlyWindowSeconds: number;
}

export type IssueResendOtpOutcome =
  | { status: "ISSUED" }
  | { status: "IN_PROGRESS" }
  | { status: "CONSUMED" }
  | { status: "COOLDOWN_ACTIVE"; retryAfterSeconds: number }
  | { status: "HOURLY_LIMIT_EXCEEDED"; retryAfterSeconds: number };

export type RollbackResendOtpStatus =
  "ROLLED_BACK" | "MISMATCHED_ISSUANCE" | "ALREADY_CONSUMED" | "NO_RECORD";

export interface VerificationTokenResolution {
  userId: string;
  resendCooldownUntilMs: number | null;
}

export interface IVerificationStore {
  storePendingVerification(input: StorePendingVerificationInput): Promise<void>;
  clearResendCooldown(userId: string): Promise<void>;
  verifyAndReserveOtp(
    input: VerifyAndReserveOtpInput,
  ): Promise<VerifyAndReserveOtpStatus>;
  consumeVerifiedOtp(userId: string, lockToken: string): Promise<void>;
  releaseOtpReservation(userId: string, lockToken: string): Promise<void>;
  issueResendOtp(input: IssueResendOtpInput): Promise<IssueResendOtpOutcome>;
  rollbackResendOtp(
    userId: string,
    expectedOtpHash: string,
    expectedIssuanceId: string,
  ): Promise<RollbackResendOtpStatus>;
  getVerificationStatusToken(
    tokenHash: string,
  ): Promise<VerificationTokenResolution | null>;
  consumeVerificationStatusToken(tokenHash: string): Promise<boolean>;
  clearPendingVerification?(userId: string): Promise<void>;
}
