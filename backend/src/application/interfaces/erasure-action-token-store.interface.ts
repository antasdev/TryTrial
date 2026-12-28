export const ERASURE_ACTION_TOKEN_STORE = Symbol(
  "ERASURE_ACTION_TOKEN_STORE",
);

export const ERASURE_ACTION_TOKEN_TTL_SECONDS = 900;
export const DEFAULT_ERASURE_ACTION_LOCK_TTL_MS = 15_000;
export const DEFAULT_ERASURE_ACTION_LOCK_RENEWAL_INTERVAL_MS = 5_000;

export interface CreateErasureActionTokenInput {
  userId: string;
  tokenHash: string;
  ttlSeconds?: number;
}

export interface ErasureActionTokenLookupResult {
  userId: string;
}

export interface ReserveErasureActionTokenInput {
  tokenHash: string;
  lockToken: string;
  lockTtlMs?: number;
}

export type ReserveErasureActionTokenOutcome =
  | { status: "RESERVED"; userId: string }
  | { status: "MISSING" }
  | { status: "EXPIRED" }
  | { status: "IN_PROGRESS" };

export interface CommitErasureActionTokenReservationInput {
  tokenHash: string;
  lockToken: string;
}

export interface ReleaseErasureActionTokenReservationInput {
  tokenHash: string;
  lockToken: string;
}

export interface RenewErasureActionTokenReservationInput {
  tokenHash: string;
  lockToken: string;
  lockTtlMs?: number;
}

export interface IErasureActionTokenStore {
  createToken(input: CreateErasureActionTokenInput): Promise<void>;
  findToken(tokenHash: string): Promise<ErasureActionTokenLookupResult | null>;
  reserveForCancellation(
    input: ReserveErasureActionTokenInput,
  ): Promise<ReserveErasureActionTokenOutcome>;
  renewReservation(
    input: RenewErasureActionTokenReservationInput,
  ): Promise<boolean>;
  commitReservation(
    input: CommitErasureActionTokenReservationInput,
  ): Promise<boolean>;
  releaseReservation(
    input: ReleaseErasureActionTokenReservationInput,
  ): Promise<boolean>;
}
