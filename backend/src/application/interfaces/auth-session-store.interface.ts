export const AUTH_SESSION_STORE = Symbol("AUTH_SESSION_STORE");

export interface StoreRefreshSessionInput {
  userId: string;
  familyId: string;
  refreshTokenHash: string;
  ttlSeconds: number;
  expectedRevokedBeforeMs?: number;
}

export type StoreRefreshSessionOutcome = "STORED" | "REVOKED";

export interface RotateRefreshSessionInput {
  userId: string;
  familyId: string;
  currentRefreshTokenHash: string;
  newRefreshTokenHash: string;
  ttlSeconds: number;
  expectedRevokedBeforeMs?: number;
}

export type RotateRefreshSessionStatus =
  "ROTATED" | "MISSING" | "EXPIRED" | "REUSE_DETECTED";

export interface RevokeAllUserSessionsInput {
  userId: string;
  accessRevocationTtlSeconds: number;
  currentFamilyId?: string;
  revokedBeforeMs?: number;
}

export interface IAuthSessionStore {
  storeRefreshSession(
    input: StoreRefreshSessionInput,
  ): Promise<StoreRefreshSessionOutcome | void>;
  rotateRefreshSession(
    input: RotateRefreshSessionInput,
  ): Promise<RotateRefreshSessionStatus>;
  revokeRefreshSessionFamily(userId: string, familyId: string): Promise<void>;
  revokeAllUserSessions(input: RevokeAllUserSessionsInput): Promise<void>;
  getUserRevocationTimestamp?(userId: string): Promise<number | null>;
  isUserRevoked(userId: string, tokenIssuedAtMs?: number): Promise<boolean>;
}
