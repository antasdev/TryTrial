import { Injectable } from "@nestjs/common";
import {
  IAuthSessionStore,
  RevokeAllUserSessionsInput,
  RotateRefreshSessionInput,
  RotateRefreshSessionStatus,
  StoreRefreshSessionInput,
  StoreRefreshSessionOutcome,
} from "../../application/interfaces/auth-session-store.interface";
import { RedisClientService } from "./redis-client.service";

const STORE_REFRESH_SESSION_LUA = `
local revokedRaw = redis.call("GET", KEYS[3])
if revokedRaw then
  local revokedMs = tonumber(revokedRaw) or 1
  local expectedMs = tonumber(ARGV[4]) or 0
  if revokedMs > expectedMs then
    return "REVOKED"
  end
end

local ttl = tonumber(ARGV[2])
redis.call("SET", KEYS[1], ARGV[1], "EX", ttl)
redis.call("SADD", KEYS[2], ARGV[3])
local currentTtl = tonumber(redis.call("TTL", KEYS[2])) or -2
if currentTtl < ttl then
  redis.call("EXPIRE", KEYS[2], ttl)
end
return "OK"
`;

const ROTATE_REFRESH_SESSION_LUA = `
local expectedRaw = ARGV[8]
if expectedRaw and expectedRaw ~= "" then
  local revokedRaw = redis.call("GET", KEYS[3])
  if revokedRaw then
    local revokedMs = tonumber(revokedRaw) or 1
    local expectedMs = tonumber(expectedRaw) or 0
    if revokedMs > expectedMs then
      redis.call("DEL", KEYS[1])
      redis.call("SREM", KEYS[2], ARGV[7])
      return "MISSING"
    end
  end
end

local raw = redis.call("GET", KEYS[1])
if not raw then
  return "MISSING"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  redis.call("SREM", KEYS[2], ARGV[7])
  return "MISSING"
end

if tostring(record.status or "") ~= "ACTIVE" then
  return "REUSE_DETECTED"
end

local nowMs = tonumber(ARGV[4])
local expiresAtMs = tonumber(record.expires_at_ms)
if expiresAtMs and expiresAtMs <= nowMs then
  redis.call("DEL", KEYS[1])
  redis.call("SREM", KEYS[2], ARGV[7])
  return "EXPIRED"
end

local storedHash = tostring(record.token_hash or "")
local submittedHash = tostring(ARGV[1] or "")
local matches = (#storedHash == #submittedHash) and (#storedHash > 0)
if matches then
  local diff = 0
  for i = 1, #storedHash do
    if string.byte(storedHash, i) ~= string.byte(submittedHash, i) then
      diff = 1
    end
  end
  matches = (diff == 0)
end

if not matches then
  record.status = "REVOKED"
  record.token_hash = ""
  record.revoked_at = ARGV[5]
  redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
  redis.call("SREM", KEYS[2], ARGV[7])
  return "REUSE_DETECTED"
end

local ttl = tonumber(ARGV[3])
record.token_hash = ARGV[2]
record.status = "ACTIVE"
record.rotated_at = ARGV[5]
record.expires_at = ARGV[6]
record.expires_at_ms = nowMs + (ttl * 1000)
redis.call("SET", KEYS[1], cjson.encode(record), "EX", ttl)
redis.call("SADD", KEYS[2], ARGV[7])
local currentTtl = tonumber(redis.call("TTL", KEYS[2])) or -2
if currentTtl < ttl then
  redis.call("EXPIRE", KEYS[2], ttl)
end
return "ROTATED"
`;

const REVOKE_REFRESH_FAMILY_LUA = `
redis.call("DEL", KEYS[1])
redis.call("SREM", KEYS[2], ARGV[1])
return "OK"
`;

const REVOKE_ALL_USER_SESSIONS_LUA = `
local prefix = ARGV[1]
local families = redis.call("SMEMBERS", KEYS[1])
for _, familyId in ipairs(families) do
  redis.call("DEL", prefix .. tostring(familyId))
end
redis.call("DEL", KEYS[1])

local currentFamilyId = tostring(ARGV[2] or "")
if currentFamilyId ~= "" then
  redis.call("DEL", prefix .. currentFamilyId)
end

local revocationTtl = tonumber(ARGV[3]) or 0
if revocationTtl > 0 then
  local nextRevoked = tonumber(ARGV[4]) or 1
  local existingRaw = redis.call("GET", KEYS[2])
  local existingRevoked = tonumber(existingRaw) or 0
  if existingRevoked >= nextRevoked then
    nextRevoked = existingRevoked + 1
  end
  local existingTtl = tonumber(redis.call("TTL", KEYS[2])) or -2
  if existingTtl > revocationTtl then
    revocationTtl = existingTtl
  end
  redis.call("SET", KEYS[2], tostring(nextRevoked), "EX", revocationTtl)
end
return "OK"
`;

/**
 * Redis-backed implementation of refresh-token family storage, atomic token
 * rotation with reuse detection, and timestamp-watermarked user revocation.
 */
@Injectable()
export class RedisAuthSessionStore implements IAuthSessionStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async storeRefreshSession(
    input: StoreRefreshSessionInput,
  ): Promise<StoreRefreshSessionOutcome> {
    const client = await this.redisClientService.getReadyClient();
    const nowMs = Date.now();
    const sessionKey = this.buildRefreshSessionKey(
      input.userId,
      input.familyId,
    );
    const familiesKey = this.buildUserFamiliesKey(input.userId);
    const revokedUserKey = this.buildRevokedUserKey(input.userId);
    const record = {
      token_hash: input.refreshTokenHash,
      user_id: input.userId,
      family_id: input.familyId,
      status: "ACTIVE",
      created_at: new Date(nowMs).toISOString(),
      expires_at: new Date(nowMs + input.ttlSeconds * 1000).toISOString(),
      expires_at_ms: nowMs + input.ttlSeconds * 1000,
    };

    const result: unknown = await client.eval(
      STORE_REFRESH_SESSION_LUA,
      3,
      sessionKey,
      familiesKey,
      revokedUserKey,
      JSON.stringify(record),
      String(input.ttlSeconds),
      input.familyId,
      String(input.expectedRevokedBeforeMs ?? 0),
    );

    if (result === "OK") {
      return "STORED";
    }
    if (result === "REVOKED") {
      return "REVOKED";
    }

    throw new Error("Unexpected Redis refresh session store result.");
  }

  async rotateRefreshSession(
    input: RotateRefreshSessionInput,
  ): Promise<RotateRefreshSessionStatus> {
    const client = await this.redisClientService.getReadyClient();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const newExpiresAtIso = new Date(
      nowMs + input.ttlSeconds * 1000,
    ).toISOString();
    const sessionKey = this.buildRefreshSessionKey(
      input.userId,
      input.familyId,
    );
    const familiesKey = this.buildUserFamiliesKey(input.userId);
    const revokedUserKey = this.buildRevokedUserKey(input.userId);

    const result: unknown = await client.eval(
      ROTATE_REFRESH_SESSION_LUA,
      3,
      sessionKey,
      familiesKey,
      revokedUserKey,
      input.currentRefreshTokenHash,
      input.newRefreshTokenHash,
      String(input.ttlSeconds),
      String(nowMs),
      nowIso,
      newExpiresAtIso,
      input.familyId,
      input.expectedRevokedBeforeMs !== undefined
        ? String(input.expectedRevokedBeforeMs)
        : "",
    );

    switch (result) {
      case "ROTATED":
      case "MISSING":
      case "EXPIRED":
      case "REUSE_DETECTED":
        return result;
      default:
        throw new Error("Unexpected Redis refresh token rotation result.");
    }
  }

  async revokeRefreshSessionFamily(
    userId: string,
    familyId: string,
  ): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const sessionKey = this.buildRefreshSessionKey(userId, familyId);
    const familiesKey = this.buildUserFamiliesKey(userId);

    await client.eval(
      REVOKE_REFRESH_FAMILY_LUA,
      2,
      sessionKey,
      familiesKey,
      familyId,
    );
  }

  async revokeAllUserSessions(
    input: RevokeAllUserSessionsInput,
  ): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const familiesKey = this.buildUserFamiliesKey(input.userId);
    const revokedUserKey = this.buildRevokedUserKey(input.userId);
    const keyPrefix = `auth:refresh:${input.userId}:`;
    const revokedBeforeMs =
      typeof input.revokedBeforeMs === "number" &&
      Number.isFinite(input.revokedBeforeMs)
        ? input.revokedBeforeMs
        : Date.now();

    await client.eval(
      REVOKE_ALL_USER_SESSIONS_LUA,
      2,
      familiesKey,
      revokedUserKey,
      keyPrefix,
      input.currentFamilyId ?? "",
      String(input.accessRevocationTtlSeconds),
      String(revokedBeforeMs),
    );
  }

  async getUserRevocationTimestamp(userId: string): Promise<number | null> {
    const client = await this.redisClientService.getReadyClient();
    const raw = await client.get(this.buildRevokedUserKey(userId));
    if (raw === null) {
      return null;
    }

    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }

  async isUserRevoked(
    userId: string,
    tokenIssuedAtMs?: number,
  ): Promise<boolean> {
    const revokedBeforeMs = await this.getUserRevocationTimestamp(userId);
    if (revokedBeforeMs === null) {
      return false;
    }

    if (revokedBeforeMs === 1 || tokenIssuedAtMs === undefined) {
      return true;
    }

    return tokenIssuedAtMs <= revokedBeforeMs;
  }

  private buildRefreshSessionKey(userId: string, familyId: string): string {
    return `auth:refresh:${userId}:${familyId}`;
  }

  private buildUserFamiliesKey(userId: string): string {
    return `auth:user_families:${userId}`;
  }

  private buildRevokedUserKey(userId: string): string {
    return `auth:revoked_user:${userId}`;
  }
}
