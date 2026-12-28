import type {
  CommitErasureActionTokenReservationInput,
  CreateErasureActionTokenInput,
  ErasureActionTokenLookupResult,
  IErasureActionTokenStore,
  ReleaseErasureActionTokenReservationInput,
  RenewErasureActionTokenReservationInput,
  ReserveErasureActionTokenInput,
  ReserveErasureActionTokenOutcome,
} from "../../src/application/interfaces/erasure-action-token-store.interface";
import {
  DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
  ERASURE_ACTION_TOKEN_TTL_SECONDS,
} from "../../src/application/interfaces/erasure-action-token-store.interface";

export interface InMemoryErasureActionTokenRecord {
  userId: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

export interface InMemoryErasureActionLockRecord {
  lockToken: string;
  expiresAtMs: number;
}

export class InMemoryErasureActionTokenStore
  implements jest.Mocked<IErasureActionTokenStore>
{
  readonly tokensByHash = new Map<string, InMemoryErasureActionTokenRecord>();
  readonly locksByHash = new Map<string, InMemoryErasureActionLockRecord>();

  reset(): void {
    this.tokensByHash.clear();
    this.locksByHash.clear();
  }

  createToken: jest.MockedFunction<IErasureActionTokenStore["createToken"]> =
    jest.fn((input: CreateErasureActionTokenInput): Promise<void> => {
      const userId = input.userId.trim();
      const tokenHash = input.tokenHash.trim();
      if (!userId) {
        throw new Error("userId is required.");
      }
      if (!tokenHash) {
        throw new Error("tokenHash is required.");
      }

      const ttlSeconds = input.ttlSeconds ?? ERASURE_ACTION_TOKEN_TTL_SECONDS;
      if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
        throw new Error("ttlSeconds must be a positive integer.");
      }

      const nowMs = Date.now();
      this.locksByHash.delete(tokenHash);
      this.tokensByHash.set(tokenHash, {
        userId,
        issuedAtMs: nowMs,
        expiresAtMs: nowMs + ttlSeconds * 1000,
      });

      return Promise.resolve();
    });

  findToken: jest.MockedFunction<IErasureActionTokenStore["findToken"]> =
    jest.fn(
      (tokenHash: string): Promise<ErasureActionTokenLookupResult | null> => {
        const normalizedHash = tokenHash.trim();
        if (!normalizedHash) {
          return Promise.resolve(null);
        }

        const record = this.tokensByHash.get(normalizedHash);
        if (!record || record.expiresAtMs <= Date.now()) {
          return Promise.resolve(null);
        }

        return Promise.resolve({ userId: record.userId });
      },
    );

  reserveForCancellation: jest.MockedFunction<
    IErasureActionTokenStore["reserveForCancellation"]
  > = jest.fn(
    (
      input: ReserveErasureActionTokenInput,
    ): Promise<ReserveErasureActionTokenOutcome> => {
      const tokenHash = input.tokenHash.trim();
      const lockToken = input.lockToken.trim();
      if (!tokenHash || !lockToken) {
        return Promise.resolve({ status: "MISSING" });
      }

      const lockTtlMs = input.lockTtlMs ?? DEFAULT_ERASURE_ACTION_LOCK_TTL_MS;
      if (!Number.isInteger(lockTtlMs) || lockTtlMs <= 0) {
        throw new Error("lockTtlMs must be a positive integer.");
      }

      const nowMs = Date.now();
      const record = this.tokensByHash.get(tokenHash);
      if (!record) {
        return Promise.resolve({ status: "MISSING" });
      }

      if (record.expiresAtMs <= nowMs) {
        this.tokensByHash.delete(tokenHash);
        this.locksByHash.delete(tokenHash);
        return Promise.resolve({ status: "EXPIRED" });
      }

      const existingLock = this.locksByHash.get(tokenHash);
      if (existingLock && existingLock.expiresAtMs > nowMs) {
        return Promise.resolve({ status: "IN_PROGRESS" });
      }

      this.locksByHash.set(tokenHash, {
        lockToken,
        expiresAtMs: nowMs + lockTtlMs,
      });

      return Promise.resolve({ status: "RESERVED", userId: record.userId });
    },
  );

  commitReservation: jest.MockedFunction<
    IErasureActionTokenStore["commitReservation"]
  > = jest.fn(
    (input: CommitErasureActionTokenReservationInput): Promise<boolean> => {
      const tokenHash = input.tokenHash.trim();
      const lockToken = input.lockToken.trim();
      if (!tokenHash || !lockToken) {
        return Promise.resolve(false);
      }

      const nowMs = Date.now();
      const lock = this.locksByHash.get(tokenHash);
      if (!lock || lock.expiresAtMs <= nowMs || lock.lockToken !== lockToken) {
        return Promise.resolve(false);
      }

      const record = this.tokensByHash.get(tokenHash);
      if (!record || record.expiresAtMs <= nowMs) {
        this.tokensByHash.delete(tokenHash);
        this.locksByHash.delete(tokenHash);
        return Promise.resolve(false);
      }

      this.tokensByHash.delete(tokenHash);
      this.locksByHash.delete(tokenHash);
      return Promise.resolve(true);
    },
  );

  releaseReservation: jest.MockedFunction<
    IErasureActionTokenStore["releaseReservation"]
  > = jest.fn(
    (input: ReleaseErasureActionTokenReservationInput): Promise<boolean> => {
      const tokenHash = input.tokenHash.trim();
      const lockToken = input.lockToken.trim();
      if (!tokenHash || !lockToken) {
        return Promise.resolve(false);
      }

      const lock = this.locksByHash.get(tokenHash);
      if (!lock || lock.expiresAtMs <= Date.now() || lock.lockToken !== lockToken) {
        return Promise.resolve(false);
      }

      this.locksByHash.delete(tokenHash);
      return Promise.resolve(true);
    },
  );

  renewReservation: jest.MockedFunction<
    IErasureActionTokenStore["renewReservation"]
  > = jest.fn(
    (input: RenewErasureActionTokenReservationInput): Promise<boolean> => {
      const tokenHash = input.tokenHash.trim();
      const lockToken = input.lockToken.trim();
      if (!tokenHash || !lockToken) {
        return Promise.resolve(false);
      }

      const lockTtlMs = input.lockTtlMs ?? DEFAULT_ERASURE_ACTION_LOCK_TTL_MS;
      if (!Number.isInteger(lockTtlMs) || lockTtlMs <= 0) {
        throw new Error("lockTtlMs must be a positive integer.");
      }

      const nowMs = Date.now();
      const lock = this.locksByHash.get(tokenHash);
      if (!lock || lock.expiresAtMs <= nowMs || lock.lockToken !== lockToken) {
        return Promise.resolve(false);
      }

      const record = this.tokensByHash.get(tokenHash);
      if (!record || record.expiresAtMs <= nowMs) {
        this.tokensByHash.delete(tokenHash);
        this.locksByHash.delete(tokenHash);
        return Promise.resolve(false);
      }

      lock.expiresAtMs = nowMs + lockTtlMs;
      return Promise.resolve(true);
    },
  );
}
