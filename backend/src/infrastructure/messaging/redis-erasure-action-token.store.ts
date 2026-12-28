import { Injectable } from "@nestjs/common";
import {
  CommitErasureActionTokenReservationInput,
  CreateErasureActionTokenInput,
  DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
  ERASURE_ACTION_TOKEN_TTL_SECONDS,
  ErasureActionTokenLookupResult,
  IErasureActionTokenStore,
  ReleaseErasureActionTokenReservationInput,
  RenewErasureActionTokenReservationInput,
  ReserveErasureActionTokenInput,
  ReserveErasureActionTokenOutcome,
} from "../../application/interfaces/erasure-action-token-store.interface";
import { RedisClientService } from "./redis-client.service";

const ERASURE_ACTION_TOKEN_PREFIX = "auth:erasure_action:";
const ERASURE_ACTION_LOCK_PREFIX = "auth:erasure_action:lock:";

const CREATE_ERASURE_ACTION_TOKEN_LUA = `
redis.call("DEL", KEYS[2])
local ttl = tonumber(ARGV[2]) or 900
redis.call("SET", KEYS[1], ARGV[1], "EX", ttl)
return "OK"
`;

const RESERVE_FOR_CANCELLATION_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "MISSING"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return "MISSING"
end

local userId = tostring(record.user_id or "")
if userId == "" then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return "MISSING"
end

local nowMs = tonumber(ARGV[3]) or 0
local expiresAtMs = tonumber(record.expires_at_ms) or 0
if expiresAtMs <= nowMs then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return "EXPIRED"
end

local lockTtlMs = tonumber(ARGV[2]) or 15000
local acquired = redis.call("SET", KEYS[2], ARGV[1], "PX", lockTtlMs, "NX")
if not acquired then
  return "IN_PROGRESS"
end

return "RESERVED:" .. userId
`;

const COMMIT_ERASURE_RESERVATION_LUA = `
if redis.call("GET", KEYS[2]) ~= ARGV[1] then
  return 0
end

local raw = redis.call("GET", KEYS[1])
if not raw then
  redis.call("DEL", KEYS[2])
  return 0
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return 0
end

local nowMs = tonumber(ARGV[2]) or 0
local expiresAtMs = tonumber(record.expires_at_ms) or 0
if expiresAtMs <= nowMs then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return 0
end

redis.call("DEL", KEYS[1])
redis.call("DEL", KEYS[2])
return 1
`;

const RELEASE_ERASURE_RESERVATION_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then
  return 0
end

redis.call("DEL", KEYS[1])
return 1
`;

const RENEW_ERASURE_RESERVATION_LUA = `
if redis.call("GET", KEYS[2]) ~= ARGV[1] then
  return 0
end

local raw = redis.call("GET", KEYS[1])
if not raw then
  redis.call("DEL", KEYS[2])
  return 0
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return 0
end

local nowMs = tonumber(ARGV[3]) or 0
local expiresAtMs = tonumber(record.expires_at_ms) or 0
if expiresAtMs <= nowMs then
  redis.call("DEL", KEYS[1])
  redis.call("DEL", KEYS[2])
  return 0
end

local lockTtlMs = tonumber(ARGV[2]) or 15000
redis.call("PEXPIRE", KEYS[2], lockTtlMs)
return 1
`;

/**
 * Redis-backed store for hashed, scoped account-erasure action tokens with
 * non-consuming lookup and lease-based atomic cancellation reservation.
 */
@Injectable()
export class RedisErasureActionTokenStore implements IErasureActionTokenStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async createToken(input: CreateErasureActionTokenInput): Promise<void> {
    const userId = this.requireNonEmpty(input.userId, "userId");
    const tokenHash = this.requireNonEmpty(input.tokenHash, "tokenHash");
    const ttlSeconds = this.resolvePositiveInt(
      input.ttlSeconds,
      ERASURE_ACTION_TOKEN_TTL_SECONDS,
      "ttlSeconds",
    );

    const client = await this.redisClientService.getReadyClient();
    const nowMs = Date.now();
    const tokenKey = this.buildTokenKey(tokenHash);
    const lockKey = this.buildLockKey(tokenHash);

    const payload = JSON.stringify({
      user_id: userId,
      issued_at_ms: nowMs,
      expires_at_ms: nowMs + ttlSeconds * 1000,
    });

    const result: unknown = await client.eval(
      CREATE_ERASURE_ACTION_TOKEN_LUA,
      2,
      tokenKey,
      lockKey,
      payload,
      String(ttlSeconds),
    );

    if (result !== "OK") {
      throw new Error(
        "Unexpected Redis erasure action token creation result.",
      );
    }
  }

  async findToken(
    tokenHash: string,
  ): Promise<ErasureActionTokenLookupResult | null> {
    const normalizedHash = tokenHash.trim();
    if (normalizedHash.length === 0) {
      return null;
    }

    const client = await this.redisClientService.getReadyClient();
    const raw = await client.get(this.buildTokenKey(normalizedHash));
    if (typeof raw !== "string" || raw.length === 0) {
      return null;
    }

    return this.parseValidLookupPayload(raw, Date.now());
  }

  async reserveForCancellation(
    input: ReserveErasureActionTokenInput,
  ): Promise<ReserveErasureActionTokenOutcome> {
    const tokenHash = input.tokenHash.trim();
    const lockToken = input.lockToken.trim();
    if (tokenHash.length === 0 || lockToken.length === 0) {
      return { status: "MISSING" };
    }

    const lockTtlMs = this.resolvePositiveInt(
      input.lockTtlMs,
      DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
      "lockTtlMs",
    );

    const client = await this.redisClientService.getReadyClient();
    const rawResult: unknown = await client.eval(
      RESERVE_FOR_CANCELLATION_LUA,
      2,
      this.buildTokenKey(tokenHash),
      this.buildLockKey(tokenHash),
      lockToken,
      String(lockTtlMs),
      String(Date.now()),
    );

    return this.parseReserveOutcome(rawResult);
  }

  async commitReservation(
    input: CommitErasureActionTokenReservationInput,
  ): Promise<boolean> {
    const tokenHash = input.tokenHash.trim();
    const lockToken = input.lockToken.trim();
    if (tokenHash.length === 0 || lockToken.length === 0) {
      return false;
    }

    const client = await this.redisClientService.getReadyClient();
    const result: unknown = await client.eval(
      COMMIT_ERASURE_RESERVATION_LUA,
      2,
      this.buildTokenKey(tokenHash),
      this.buildLockKey(tokenHash),
      lockToken,
      String(Date.now()),
    );

    return result === 1;
  }

  async releaseReservation(
    input: ReleaseErasureActionTokenReservationInput,
  ): Promise<boolean> {
    const tokenHash = input.tokenHash.trim();
    const lockToken = input.lockToken.trim();
    if (tokenHash.length === 0 || lockToken.length === 0) {
      return false;
    }

    const client = await this.redisClientService.getReadyClient();
    const result: unknown = await client.eval(
      RELEASE_ERASURE_RESERVATION_LUA,
      1,
      this.buildLockKey(tokenHash),
      lockToken,
    );

    return result === 1;
  }

  async renewReservation(
    input: RenewErasureActionTokenReservationInput,
  ): Promise<boolean> {
    const tokenHash = input.tokenHash.trim();
    const lockToken = input.lockToken.trim();
    if (tokenHash.length === 0 || lockToken.length === 0) {
      return false;
    }

    const lockTtlMs = this.resolvePositiveInt(
      input.lockTtlMs,
      DEFAULT_ERASURE_ACTION_LOCK_TTL_MS,
      "lockTtlMs",
    );

    const client = await this.redisClientService.getReadyClient();
    const result: unknown = await client.eval(
      RENEW_ERASURE_RESERVATION_LUA,
      2,
      this.buildTokenKey(tokenHash),
      this.buildLockKey(tokenHash),
      lockToken,
      String(lockTtlMs),
      String(Date.now()),
    );

    return result === 1;
  }

  private buildTokenKey(tokenHash: string): string {
    return `${ERASURE_ACTION_TOKEN_PREFIX}${tokenHash}`;
  }

  private buildLockKey(tokenHash: string): string {
    return `${ERASURE_ACTION_LOCK_PREFIX}${tokenHash}`;
  }

  private requireNonEmpty(value: string, fieldName: string): string {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed.length === 0) {
      throw new Error(`${fieldName} is required.`);
    }
    return trimmed;
  }

  private resolvePositiveInt(
    value: number | undefined,
    fallback: number,
    fieldName: string,
  ): number {
    if (value === undefined) {
      return fallback;
    }
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`${fieldName} must be a positive integer.`);
    }
    return value;
  }

  private parseValidLookupPayload(
    raw: string,
    nowMs: number,
  ): ErasureActionTokenLookupResult | null {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) {
        return null;
      }

      const record = parsed as Record<string, unknown>;
      const userId =
        typeof record.user_id === "string" ? record.user_id.trim() : "";
      const expiresAtMs =
        typeof record.expires_at_ms === "number"
          ? record.expires_at_ms
          : Number.NaN;

      if (!userId || !Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
        return null;
      }

      return { userId };
    } catch {
      return null;
    }
  }

  private parseReserveOutcome(result: unknown): ReserveErasureActionTokenOutcome {
    if (result === "MISSING") {
      return { status: "MISSING" };
    }
    if (result === "EXPIRED") {
      return { status: "EXPIRED" };
    }
    if (result === "IN_PROGRESS") {
      return { status: "IN_PROGRESS" };
    }
    if (typeof result === "string" && result.startsWith("RESERVED:")) {
      const userId = result.slice("RESERVED:".length).trim();
      if (userId.length > 0) {
        return { status: "RESERVED", userId };
      }
    }

    throw new Error(
      "Unexpected Redis erasure action token reservation result.",
    );
  }
}
