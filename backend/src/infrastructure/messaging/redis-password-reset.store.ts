import { Injectable } from "@nestjs/common";
import {
  CheckPasswordResetCooldownInput,
  CheckPasswordResetCooldownOutcome,
  IPasswordResetStore,
  IssuePasswordResetTokenInput,
  ReservePasswordResetTokenInput,
  ReservePasswordResetTokenOutcome,
} from "../../application/interfaces/password-reset-store.interface";
import { RedisClientService } from "./redis-client.service";

const PASSWORD_RESET_TOKEN_PREFIX = "auth:password_reset:token:";
const PASSWORD_RESET_LOCK_PREFIX = "auth:password_reset:lock:";

const CHECK_AND_RECORD_COOLDOWN_LUA = `
local cooldownTtl = tonumber(redis.call("TTL", KEYS[1])) or -2
if cooldownTtl > 0 then
  return "COOLDOWN_ACTIVE:" .. tostring(cooldownTtl)
end

local maxRequests = tonumber(ARGV[2]) or 5
local hourlyWindow = tonumber(ARGV[3]) or 3600
local currentCount = tonumber(redis.call("GET", KEYS[2]) or "0") or 0
if currentCount >= maxRequests then
  local quotaTtl = tonumber(redis.call("TTL", KEYS[2])) or -1
  if quotaTtl < 1 then
    quotaTtl = hourlyWindow
  end
  return "HOURLY_LIMIT_EXCEEDED:" .. tostring(quotaTtl)
end

local newCount = redis.call("INCR", KEYS[2])
if newCount == 1 then
  redis.call("EXPIRE", KEYS[2], hourlyWindow)
else
  local quotaTtl = tonumber(redis.call("TTL", KEYS[2])) or -1
  if quotaTtl == -1 then
    redis.call("EXPIRE", KEYS[2], hourlyWindow)
  end
end

local cooldownSec = tonumber(ARGV[1]) or 60
if cooldownSec > 0 then
  redis.call("SET", KEYS[1], "1", "EX", cooldownSec)
end

return "ALLOWED"
`;

const ISSUE_RESET_TOKEN_LUA = `
local previousHash = redis.call("GET", KEYS[2])
if previousHash and previousHash ~= "" and previousHash ~= ARGV[2] then
  local prevKey = ARGV[4] .. tostring(previousHash)
  local prevRaw = redis.call("GET", prevKey)
  if prevRaw then
    local ok, prevRecord = pcall(cjson.decode, prevRaw)
    if ok and type(prevRecord) == "table" and tostring(prevRecord.status or "") == "COMMITTING" then
      prevRecord.superseded = true
      redis.call("SET", prevKey, cjson.encode(prevRecord), "KEEPTTL")
    else
      redis.call("DEL", prevKey)
      redis.call("DEL", ARGV[5] .. tostring(previousHash))
    end
  else
    redis.call("DEL", ARGV[5] .. tostring(previousHash))
  end
end

local ttl = tonumber(ARGV[3]) or 900
redis.call("SET", KEYS[1], ARGV[1], "EX", ttl)
redis.call("SET", KEYS[2], ARGV[2], "EX", ttl)
return "OK"
`;

const ROLLBACK_ISSUED_TOKEN_LUA = `
redis.call("DEL", KEYS[1])

local pointerHash = redis.call("GET", KEYS[2])
if pointerHash and tostring(pointerHash) == tostring(ARGV[1]) then
  redis.call("DEL", KEYS[2])
end

return "ROLLED_BACK"
`;

const RESERVE_RESET_TOKEN_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "MISSING"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  return "MISSING"
end

if record.superseded == true then
  redis.call("DEL", KEYS[1])
  return "MISSING"
end

local status = tostring(record.status or "")
if status == "CONSUMED" then
  return "CONSUMED"
end

if status == "COMMITTING" then
  return "IN_PROGRESS"
end

if status ~= "PENDING" then
  return "MISSING"
end

local nowMs = tonumber(ARGV[3]) or 0
local expiresAtMs = tonumber(record.expires_at_ms) or 0
if expiresAtMs <= nowMs then
  redis.call("DEL", KEYS[1])
  return "EXPIRED"
end

if redis.call("EXISTS", KEYS[2]) == 1 then
  return "IN_PROGRESS"
end

record.status = "COMMITTING"
record.lock_token = ARGV[1]
redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
redis.call("SET", KEYS[2], ARGV[1], "PX", tonumber(ARGV[2]) or 15000)

return "RESERVED:" .. tostring(record.user_id or "")
`;

const CONFIRM_RESET_RESERVATION_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return 0
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  return 0
end

if record.superseded == true then
  return 0
end

if tostring(record.status or "") ~= "COMMITTING" or tostring(record.lock_token or "") ~= tostring(ARGV[1]) then
  return 0
end

return 1
`;

const RELEASE_RESET_RESERVATION_LUA = `
if redis.call("GET", KEYS[2]) == ARGV[1] then
  redis.call("DEL", KEYS[2])
end

local raw = redis.call("GET", KEYS[1])
if raw then
  local ok, record = pcall(cjson.decode, raw)
  if ok and type(record) == "table" and tostring(record.status or "") == "COMMITTING" and tostring(record.lock_token or "") == tostring(ARGV[1]) then
    if record.superseded == true then
      redis.call("DEL", KEYS[1])
    else
      record.status = "PENDING"
      record.lock_token = cjson.null
      redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
    end
  end
end

return "OK"
`;

const CONSUME_RESET_TOKEN_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  if redis.call("GET", KEYS[3]) == ARGV[2] then
    redis.call("DEL", KEYS[3])
  end
  return 0
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" then
  redis.call("DEL", KEYS[1])
  if redis.call("GET", KEYS[3]) == ARGV[2] then
    redis.call("DEL", KEYS[3])
  end
  return 0
end

if tostring(record.status or "") == "CONSUMED" then
  if redis.call("GET", KEYS[3]) == ARGV[2] then
    redis.call("DEL", KEYS[3])
  end
  return 0
end

if tostring(record.status or "") ~= "COMMITTING" or tostring(record.lock_token or "") ~= tostring(ARGV[2]) then
  return 0
end

record.status = "CONSUMED"
record.user_id = ""
record.lock_token = cjson.null
record.consumed_at = ARGV[3]
redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")

local pointerHash = redis.call("GET", KEYS[2])
if pointerHash and tostring(pointerHash) == tostring(ARGV[1]) then
  redis.call("DEL", KEYS[2])
end

if redis.call("GET", KEYS[3]) == ARGV[2] then
  redis.call("DEL", KEYS[3])
end

return 1
`;

@Injectable()
export class RedisPasswordResetStore implements IPasswordResetStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async checkAndRecordCooldown(
    input: CheckPasswordResetCooldownInput,
  ): Promise<CheckPasswordResetCooldownOutcome> {
    const client = await this.redisClientService.getReadyClient();
    const cooldownKey = this.buildCooldownKey(input.emailHash);
    const quotaKey = this.buildQuotaKey(input.emailHash);

    const rawResult: unknown = await client.eval(
      CHECK_AND_RECORD_COOLDOWN_LUA,
      2,
      cooldownKey,
      quotaKey,
      String(input.cooldownSeconds),
      String(input.maxRequestsPerHour),
      String(input.hourlyWindowSeconds),
    );

    return this.parseCooldownOutcome(rawResult);
  }

  async issueResetToken(input: IssuePasswordResetTokenInput): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(input.tokenHash);
    const userPointerKey = this.buildUserPointerKey(input.userId);
    const nowMs = Date.now();

    const record = {
      user_id: input.userId,
      email_hash: input.emailHash,
      status: "PENDING",
      issued_at_ms: nowMs,
      expires_at_ms: nowMs + input.ttlSeconds * 1000,
    };

    const result: unknown = await client.eval(
      ISSUE_RESET_TOKEN_LUA,
      2,
      tokenKey,
      userPointerKey,
      JSON.stringify(record),
      input.tokenHash,
      String(input.ttlSeconds),
      PASSWORD_RESET_TOKEN_PREFIX,
      PASSWORD_RESET_LOCK_PREFIX,
    );

    if (result !== "OK") {
      throw new Error("Unexpected Redis password reset token issuance result.");
    }
  }

  async rollbackIssuedToken(
    tokenHash: string,
    userId: string,
    _emailHash: string,
  ): Promise<void> {
    void _emailHash;
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(tokenHash);
    const userPointerKey = this.buildUserPointerKey(userId);

    // Deliberately keep cooldown and hourly quota keys intact on SMTP failure
    // so registered and unknown accounts exhibit identical cooldown behavior.
    await client.eval(
      ROLLBACK_ISSUED_TOKEN_LUA,
      2,
      tokenKey,
      userPointerKey,
      tokenHash,
    );
  }

  async confirmResetTokenReservation(
    tokenHash: string,
    lockToken: string,
  ): Promise<boolean> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(tokenHash);

    const result: unknown = await client.eval(
      CONFIRM_RESET_RESERVATION_LUA,
      1,
      tokenKey,
      lockToken,
    );

    return result === 1;
  }

  async reserveResetToken(
    input: ReservePasswordResetTokenInput,
  ): Promise<ReservePasswordResetTokenOutcome> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(input.tokenHash);
    const lockKey = this.buildLockKey(input.tokenHash);
    const nowMs = Date.now();

    const rawResult: unknown = await client.eval(
      RESERVE_RESET_TOKEN_LUA,
      2,
      tokenKey,
      lockKey,
      input.lockToken,
      String(input.lockTtlMs),
      String(nowMs),
    );

    return this.parseReserveOutcome(rawResult);
  }

  async releaseResetTokenReservation(
    tokenHash: string,
    lockToken: string,
  ): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(tokenHash);
    const lockKey = this.buildLockKey(tokenHash);

    await client.eval(
      RELEASE_RESET_RESERVATION_LUA,
      2,
      tokenKey,
      lockKey,
      lockToken,
    );
  }

  async consumeResetToken(
    tokenHash: string,
    userId: string,
    lockToken: string,
  ): Promise<boolean> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = this.buildTokenKey(tokenHash);
    const userPointerKey = this.buildUserPointerKey(userId);
    const lockKey = this.buildLockKey(tokenHash);

    const consumedCount: unknown = await client.eval(
      CONSUME_RESET_TOKEN_LUA,
      3,
      tokenKey,
      userPointerKey,
      lockKey,
      tokenHash,
      lockToken,
      new Date().toISOString(),
    );

    return consumedCount === 1;
  }

  private buildTokenKey(tokenHash: string): string {
    return `${PASSWORD_RESET_TOKEN_PREFIX}${tokenHash}`;
  }

  private buildUserPointerKey(userId: string): string {
    return `auth:password_reset:user:${userId}`;
  }

  private buildLockKey(tokenHash: string): string {
    return `auth:password_reset:lock:${tokenHash}`;
  }

  private buildCooldownKey(emailHash: string): string {
    return `auth:password_reset:cooldown:${emailHash}`;
  }

  private buildQuotaKey(emailHash: string): string {
    return `auth:password_reset:quota:${emailHash}`;
  }

  private parseCooldownOutcome(
    result: unknown,
  ): CheckPasswordResetCooldownOutcome {
    if (result === "ALLOWED") {
      return { status: "ALLOWED" };
    }

    if (typeof result === "string") {
      if (result.startsWith("COOLDOWN_ACTIVE:")) {
        const retryAfterSeconds = Number.parseInt(
          result.slice("COOLDOWN_ACTIVE:".length),
          10,
        );
        if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
          return { status: "COOLDOWN_ACTIVE", retryAfterSeconds };
        }
      }

      if (result.startsWith("HOURLY_LIMIT_EXCEEDED:")) {
        const retryAfterSeconds = Number.parseInt(
          result.slice("HOURLY_LIMIT_EXCEEDED:".length),
          10,
        );
        if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
          return { status: "HOURLY_LIMIT_EXCEEDED", retryAfterSeconds };
        }
      }
    }

    throw new Error("Unexpected Redis password reset cooldown result.");
  }

  private parseReserveOutcome(
    result: unknown,
  ): ReservePasswordResetTokenOutcome {
    if (
      result === "MISSING" ||
      result === "EXPIRED" ||
      result === "CONSUMED" ||
      result === "IN_PROGRESS"
    ) {
      return { status: result };
    }

    if (typeof result === "string" && result.startsWith("RESERVED:")) {
      const userId = result.slice("RESERVED:".length).trim();
      if (userId.length > 0) {
        return { status: "RESERVED", userId };
      }
      return { status: "MISSING" };
    }

    throw new Error("Unexpected Redis password reset reservation result.");
  }
}
