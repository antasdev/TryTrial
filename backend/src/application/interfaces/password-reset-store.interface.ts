export const PASSWORD_RESET_STORE = Symbol("PASSWORD_RESET_STORE");

export interface CheckPasswordResetCooldownInput {
  emailHash: string;
  cooldownSeconds: number;
  maxRequestsPerHour: number;
  hourlyWindowSeconds: number;
}

export type CheckPasswordResetCooldownOutcome =
  | { status: "ALLOWED" }
  | { status: "COOLDOWN_ACTIVE"; retryAfterSeconds: number }
  | { status: "HOURLY_LIMIT_EXCEEDED"; retryAfterSeconds: number };

export interface IssuePasswordResetTokenInput {
  userId: string;
  emailHash: string;
  tokenHash: string;
  ttlSeconds: number;
}

export interface ReservePasswordResetTokenInput {
  tokenHash: string;
  lockToken: string;
  lockTtlMs: number;
}

export type ReservePasswordResetTokenOutcome =
  | { status: "RESERVED"; userId: string }
  | { status: "MISSING" }
  | { status: "EXPIRED" }
  | { status: "CONSUMED" }
  | { status: "IN_PROGRESS" };

export interface IPasswordResetStore {
  checkAndRecordCooldown(
    input: CheckPasswordResetCooldownInput,
  ): Promise<CheckPasswordResetCooldownOutcome>;
  issueResetToken(input: IssuePasswordResetTokenInput): Promise<void>;
  rollbackIssuedToken(
    tokenHash: string,
    userId: string,
    emailHash: string,
  ): Promise<void>;
  reserveResetToken(
    input: ReservePasswordResetTokenInput,
  ): Promise<ReservePasswordResetTokenOutcome>;
  confirmResetTokenReservation?(
    tokenHash: string,
    lockToken: string,
  ): Promise<boolean>;
  releaseResetTokenReservation(
    tokenHash: string,
    lockToken: string,
  ): Promise<void>;
  consumeResetToken(
    tokenHash: string,
    userId: string,
    lockToken: string,
  ): Promise<boolean>;
}
