import type {
  CheckPasswordResetCooldownInput,
  CheckPasswordResetCooldownOutcome,
  IPasswordResetStore,
  IssuePasswordResetTokenInput,
  ReservePasswordResetTokenInput,
  ReservePasswordResetTokenOutcome,
} from "../../src/application/interfaces/password-reset-store.interface";

export interface InMemoryResetRecord {
  userId: string;
  emailHash: string;
  status: "PENDING" | "COMMITTING" | "CONSUMED";
  lockToken: string | null;
  superseded?: boolean;
  expiresAtMs: number;
}

export class InMemoryPasswordResetStore
  implements jest.Mocked<IPasswordResetStore>
{
  readonly resetTokensByHash = new Map<string, InMemoryResetRecord>();
  readonly userTokenPointers = new Map<string, string>();
  readonly cooldownEmails = new Set<string>();

  reset(): void {
    this.resetTokensByHash.clear();
    this.userTokenPointers.clear();
    this.cooldownEmails.clear();
  }

  checkAndRecordCooldown: jest.MockedFunction<
    IPasswordResetStore["checkAndRecordCooldown"]
  > = jest.fn(
    (
      input: CheckPasswordResetCooldownInput,
    ): Promise<CheckPasswordResetCooldownOutcome> => {
      if (
        input.cooldownSeconds > 0 &&
        this.cooldownEmails.has(input.emailHash)
      ) {
        return Promise.resolve({
          status: "COOLDOWN_ACTIVE",
          retryAfterSeconds: input.cooldownSeconds,
        });
      }
      this.cooldownEmails.add(input.emailHash);
      return Promise.resolve({ status: "ALLOWED" });
    },
  );

  issueResetToken: jest.MockedFunction<IPasswordResetStore["issueResetToken"]> =
    jest.fn((input: IssuePasswordResetTokenInput) => {
      const prev = this.userTokenPointers.get(input.userId);
      if (prev && prev !== input.tokenHash) {
        const prevRecord = this.resetTokensByHash.get(prev);
        if (prevRecord?.status === "COMMITTING") {
          prevRecord.superseded = true;
        } else {
          this.resetTokensByHash.delete(prev);
        }
      }

      this.resetTokensByHash.set(input.tokenHash, {
        userId: input.userId,
        emailHash: input.emailHash,
        status: "PENDING",
        lockToken: null,
        expiresAtMs: Date.now() + input.ttlSeconds * 1000,
      });
      this.userTokenPointers.set(input.userId, input.tokenHash);
      return Promise.resolve();
    });

  rollbackIssuedToken: jest.MockedFunction<
    IPasswordResetStore["rollbackIssuedToken"]
  > = jest.fn((tokenHash: string, userId: string, emailHash: string) => {
    void emailHash;
    this.resetTokensByHash.delete(tokenHash);
    if (this.userTokenPointers.get(userId) === tokenHash) {
      this.userTokenPointers.delete(userId);
    }
    return Promise.resolve();
  });

  reserveResetToken: jest.MockedFunction<
    IPasswordResetStore["reserveResetToken"]
  > = jest.fn(
    (
      input: ReservePasswordResetTokenInput,
    ): Promise<ReservePasswordResetTokenOutcome> => {
      const record = this.resetTokensByHash.get(input.tokenHash);
      if (!record) {
        return Promise.resolve({ status: "MISSING" });
      }
      if (record.status === "CONSUMED") {
        return Promise.resolve({ status: "CONSUMED" });
      }
      if (record.expiresAtMs <= Date.now()) {
        return Promise.resolve({ status: "EXPIRED" });
      }
      if (record.status === "COMMITTING") {
        return Promise.resolve({ status: "IN_PROGRESS" });
      }

      record.status = "COMMITTING";
      record.lockToken = input.lockToken;
      return Promise.resolve({ status: "RESERVED", userId: record.userId });
    },
  );

  confirmResetTokenReservation: jest.MockedFunction<
    IPasswordResetStore["confirmResetTokenReservation"]
  > = jest.fn((tokenHash: string, lockToken: string) => {
    const record = this.resetTokensByHash.get(tokenHash);
    const activePointer = record
      ? this.userTokenPointers.get(record.userId)
      : undefined;
    const valid =
      !!record &&
      record.status === "COMMITTING" &&
      record.lockToken === lockToken &&
      !record.superseded &&
      activePointer === tokenHash;
    return Promise.resolve(valid);
  });

  releaseResetTokenReservation: jest.MockedFunction<
    IPasswordResetStore["releaseResetTokenReservation"]
  > = jest.fn((tokenHash: string, lockToken: string) => {
    const record = this.resetTokensByHash.get(tokenHash);
    if (
      record &&
      record.status === "COMMITTING" &&
      record.lockToken === lockToken
    ) {
      if (record.superseded) {
        this.resetTokensByHash.delete(tokenHash);
      } else {
        record.status = "PENDING";
        record.lockToken = null;
      }
    }
    return Promise.resolve();
  });

  consumeResetToken: jest.MockedFunction<
    IPasswordResetStore["consumeResetToken"]
  > = jest.fn((tokenHash: string, userId: string, lockToken: string) => {
    const record = this.resetTokensByHash.get(tokenHash);
    if (
      !record ||
      record.userId !== userId ||
      record.status !== "COMMITTING" ||
      record.lockToken !== lockToken
    ) {
      return Promise.resolve(false);
    }

    record.status = "CONSUMED";
    record.lockToken = null;
    if (this.userTokenPointers.get(userId) === tokenHash) {
      this.userTokenPointers.delete(userId);
    }
    return Promise.resolve(true);
  });
}
