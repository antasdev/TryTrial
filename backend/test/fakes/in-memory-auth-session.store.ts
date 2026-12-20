import { timingSafeEqual } from "node:crypto";
import type {
  IAuthSessionStore,
  RevokeAllUserSessionsInput,
  RotateRefreshSessionInput,
  RotateRefreshSessionStatus,
  StoreRefreshSessionInput,
  StoreRefreshSessionOutcome,
} from "../../src/application/interfaces/auth-session-store.interface";

export interface InMemoryRefreshSession {
  tokenHash: string;
  refreshTokenHash: string;
  ttlSeconds: number;
  status: "ACTIVE" | "REVOKED";
  expiresAtMs: number;
}

export class InMemoryAuthSessionStore
  implements jest.Mocked<IAuthSessionStore>
{
  readonly sessionsByKey = new Map<string, InMemoryRefreshSession>();
  readonly familiesByUserId = new Map<string, Set<string>>();
  readonly revokedUsers = new Set<string>();
  readonly forceRevokedUsers = new Set<string>();
  readonly revokedBeforeByUser = new Map<string, number>();

  forceRevokeUser(userId: string): void {
    this.forceRevokedUsers.add(userId);
    this.revokedUsers.add(userId);
  }

  clearUserRevocation(userId: string): void {
    this.forceRevokedUsers.delete(userId);
    this.revokedUsers.delete(userId);
    this.revokedBeforeByUser.delete(userId);
  }

  reset(): void {
    this.sessionsByKey.clear();
    this.familiesByUserId.clear();
    this.revokedUsers.clear();
    this.forceRevokedUsers.clear();
    this.revokedBeforeByUser.clear();
  }

  storeRefreshSession: jest.MockedFunction<
    IAuthSessionStore["storeRefreshSession"]
  > = jest.fn(
    (input: StoreRefreshSessionInput): Promise<StoreRefreshSessionOutcome> => {
      const revokedBefore = this.revokedBeforeByUser.get(input.userId);
      if (
        this.forceRevokedUsers.has(input.userId) ||
        (input.expectedRevokedBeforeMs !== undefined &&
          revokedBefore !== undefined &&
          revokedBefore !== input.expectedRevokedBeforeMs) ||
        (input.expectedRevokedBeforeMs === undefined &&
          revokedBefore !== undefined)
      ) {
        return Promise.resolve("REVOKED");
      }

      const sessionKey = `auth:refresh:${input.userId}:${input.familyId}`;
      this.sessionsByKey.set(sessionKey, {
        tokenHash: input.refreshTokenHash,
        refreshTokenHash: input.refreshTokenHash,
        ttlSeconds: input.ttlSeconds,
        status: "ACTIVE",
        expiresAtMs: Date.now() + input.ttlSeconds * 1000,
      });

      const familySet =
        this.familiesByUserId.get(input.userId) ?? new Set<string>();
      familySet.add(input.familyId);
      this.familiesByUserId.set(input.userId, familySet);
      return Promise.resolve("STORED");
    },
  );

  rotateRefreshSession: jest.MockedFunction<
    IAuthSessionStore["rotateRefreshSession"]
  > = jest.fn(
    (input: RotateRefreshSessionInput): Promise<RotateRefreshSessionStatus> => {
      const sessionKey = `auth:refresh:${input.userId}:${input.familyId}`;
      const existing = this.sessionsByKey.get(sessionKey);
      if (!existing) {
        return Promise.resolve("MISSING");
      }
      if (existing.status !== "ACTIVE") {
        return Promise.resolve("REUSE_DETECTED");
      }
      if (existing.expiresAtMs <= Date.now()) {
        this.sessionsByKey.delete(sessionKey);
        return Promise.resolve("EXPIRED");
      }

      const expectedBuf = Buffer.from(existing.tokenHash, "utf8");
      const currentBuf = Buffer.from(input.currentRefreshTokenHash, "utf8");
      if (
        expectedBuf.length !== currentBuf.length ||
        !timingSafeEqual(expectedBuf, currentBuf)
      ) {
        existing.status = "REVOKED";
        existing.tokenHash = "";
        existing.refreshTokenHash = "";
        this.familiesByUserId.get(input.userId)?.delete(input.familyId);
        return Promise.resolve("REUSE_DETECTED");
      }

      existing.tokenHash = input.newRefreshTokenHash;
      existing.refreshTokenHash = input.newRefreshTokenHash;
      existing.ttlSeconds = input.ttlSeconds;
      existing.expiresAtMs = Date.now() + input.ttlSeconds * 1000;
      return Promise.resolve("ROTATED");
    },
  );

  revokeRefreshSessionFamily: jest.MockedFunction<
    IAuthSessionStore["revokeRefreshSessionFamily"]
  > = jest.fn((userId: string, familyId: string) => {
    this.sessionsByKey.delete(`auth:refresh:${userId}:${familyId}`);
    this.familiesByUserId.get(userId)?.delete(familyId);
    return Promise.resolve();
  });

  revokeAllUserSessions: jest.MockedFunction<
    IAuthSessionStore["revokeAllUserSessions"]
  > = jest.fn((input: RevokeAllUserSessionsInput) => {
    const familySet = this.familiesByUserId.get(input.userId);
    if (familySet) {
      for (const fid of familySet) {
        this.sessionsByKey.delete(`auth:refresh:${input.userId}:${fid}`);
      }
    }
    this.familiesByUserId.delete(input.userId);

    if (input.currentFamilyId) {
      this.sessionsByKey.delete(
        `auth:refresh:${input.userId}:${input.currentFamilyId}`,
      );
    }

    const existing = this.revokedBeforeByUser.get(input.userId) ?? 0;
    const candidate = input.revokedBeforeMs ?? Date.now();
    const nextRevoked = existing >= candidate ? existing + 1 : candidate;
    this.revokedBeforeByUser.set(input.userId, nextRevoked);
    this.revokedUsers.add(input.userId);
    return Promise.resolve();
  });

  getUserRevocationTimestamp: jest.MockedFunction<
    IAuthSessionStore["getUserRevocationTimestamp"]
  > = jest.fn((userId: string) =>
    Promise.resolve(this.revokedBeforeByUser.get(userId) ?? null),
  );

  isUserRevoked: jest.MockedFunction<IAuthSessionStore["isUserRevoked"]> =
    jest.fn((userId: string, tokenIssuedAtMs?: number) => {
      if (this.forceRevokedUsers.has(userId)) {
        return Promise.resolve(true);
      }

      const revokedBefore = this.revokedBeforeByUser.get(userId);
      if (revokedBefore === undefined) {
        return Promise.resolve(false);
      }
      if (tokenIssuedAtMs === undefined) {
        return Promise.resolve(true);
      }
      return Promise.resolve(tokenIssuedAtMs <= revokedBefore);
    });
}
