import { Injectable } from "@nestjs/common";
import {
  IssueResendOtpInput,
  IssueResendOtpOutcome,
  IVerificationStore,
  RollbackResendOtpStatus,
  StorePendingVerificationInput,
  VerificationTokenResolution,
  VerifyAndReserveOtpInput,
  VerifyAndReserveOtpStatus,
} from "../../application/interfaces/verification-store.interface";
import { RedisClientService } from "./redis-client.service";

interface StoredOtpRecord {
  otp_hash: string;
  attempts: number;
  max_attempts: number;
  cooldown_until: number;
  expires_at: number;
  consumed: boolean;
  issuance_id?: string;
}

const VERIFY_AND_RESERVE_OTP_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "MISSING"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" or record[1] ~= nil then
  redis.call("DEL", KEYS[1])
  return "MISSING"
end

if record.consumed == true then
  return "CONSUMED"
end

local expiresAt = tonumber(record.expires_at) or 0
if expiresAt <= tonumber(ARGV[4]) then
  return "EXPIRED"
end

local attempts = tonumber(record.attempts) or 0
local maxAttempts = tonumber(record.max_attempts) or 5
local storedHash = tostring(record.otp_hash or "")
if attempts >= maxAttempts or storedHash == "" then
  return "LIMIT_EXCEEDED"
end

if redis.call("EXISTS", KEYS[2]) == 1 then
  return "IN_PROGRESS"
end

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
  attempts = attempts + 1
  record.attempts = attempts
  if attempts >= maxAttempts then
    record.otp_hash = ""
  end
  redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
  if attempts >= maxAttempts then
    return "ATTEMPT_LIMIT_REACHED"
  end
  return "MISMATCH"
end

redis.call("SET", KEYS[2], ARGV[2], "PX", tonumber(ARGV[3]))
return "RESERVED"
`;

const CONSUME_VERIFIED_OTP_LUA = `
local currentLock = redis.call("GET", KEYS[2])
if currentLock ~= ARGV[1] then
  return "LOCK_MISMATCH"
end

local raw = redis.call("GET", KEYS[1])
if raw then
  local ok, record = pcall(cjson.decode, raw)
  if not ok or type(record) ~= "table" or record[1] ~= nil then
    redis.call("DEL", KEYS[1])
    redis.call("DEL", KEYS[2])
    return "CORRUPTED"
  end
  record.consumed = true
  record.otp_hash = ""
  redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
end

redis.call("DEL", KEYS[2])
return "OK"
`;

const CLEAR_RESEND_COOLDOWN_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "MISSING"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" or record[1] ~= nil then
  redis.call("DEL", KEYS[1])
  return "CORRUPTED"
end

local pttl = tonumber(redis.call("PTTL", KEYS[1])) or -2
if pttl == -2 then
  return "MISSING"
end

record.cooldown_until = 0
if pttl == -1 then
  redis.call("SET", KEYS[1], cjson.encode(record))
else
  redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")
end

return "OK"
`;

const RELEASE_OTP_RESERVATION_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

const ISSUE_RESEND_OTP_LUA = `
if redis.call("EXISTS", KEYS[3]) == 1 then
  return "IN_PROGRESS"
end

local nowMs = tonumber(ARGV[8])
local raw = redis.call("GET", KEYS[1])
if raw then
  local ok, existing = pcall(cjson.decode, raw)
  if not ok or type(existing) ~= "table" or existing[1] ~= nil then
    redis.call("DEL", KEYS[1])
  else
    if existing.consumed == true then
      return "CONSUMED"
    end
    local cooldownUntil = tonumber(existing.cooldown_until) or 0
    if cooldownUntil > nowMs then
      local retryAfter = math.ceil((cooldownUntil - nowMs) / 1000)
      if retryAfter < 1 then
        retryAfter = 1
      end
      return "COOLDOWN_ACTIVE:" .. tostring(retryAfter)
    end
  end
end

local maxResends = tonumber(ARGV[6]) or 5
local hourlyWindow = tonumber(ARGV[7]) or 3600
local currentCount = tonumber(redis.call("GET", KEYS[2]) or "0") or 0
if currentCount >= maxResends then
  local ttl = redis.call("TTL", KEYS[2])
  if ttl < 1 then
    ttl = hourlyWindow
  end
  return "HOURLY_LIMIT_EXCEEDED:" .. tostring(ttl)
end

local newCount = redis.call("INCR", KEYS[2])
if newCount == 1 then
  redis.call("EXPIRE", KEYS[2], hourlyWindow)
else
  local quotaTtl = redis.call("TTL", KEYS[2])
  if quotaTtl == -1 then
    redis.call("EXPIRE", KEYS[2], hourlyWindow)
  end
end

local otpTtl = tonumber(ARGV[3]) or 600
local cooldownSec = tonumber(ARGV[4]) or 60
local nextRecord = {
  otp_hash = ARGV[1],
  attempts = 0,
  max_attempts = tonumber(ARGV[5]) or 5,
  cooldown_until = nowMs + (cooldownSec * 1000),
  expires_at = nowMs + (otpTtl * 1000),
  consumed = false,
  issuance_id = ARGV[2]
}
redis.call("SET", KEYS[1], cjson.encode(nextRecord), "EX", otpTtl)
return "ISSUED"
`;

const ROLLBACK_RESEND_OTP_LUA = `
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "NO_RECORD"
end

local ok, record = pcall(cjson.decode, raw)
if not ok or type(record) ~= "table" or record[1] ~= nil then
  redis.call("DEL", KEYS[1])
  return "NO_RECORD"
end

if tostring(record.issuance_id or "") ~= tostring(ARGV[2]) or tostring(record.otp_hash or "") ~= tostring(ARGV[1]) then
  return "MISMATCHED_ISSUANCE"
end

if record.consumed == true then
  return "ALREADY_CONSUMED"
end

record.cooldown_until = 0
redis.call("SET", KEYS[1], cjson.encode(record), "KEEPTTL")

local quotaRaw = redis.call("GET", KEYS[2])
if quotaRaw then
  local count = tonumber(quotaRaw) or 0
  if count <= 1 then
    redis.call("DEL", KEYS[2])
  else
    redis.call("DECR", KEYS[2])
  end
end

return "ROLLED_BACK"
`;

const CONSUME_VERIFICATION_TOKEN_LUA = `
return redis.call("DEL", KEYS[1])
`;

/**
 * Redis-backed implementation of email verification OTPs, resend quotas/cooldowns,
 * and single-use verification-status tokens.
 */
@Injectable()
export class RedisVerificationStore implements IVerificationStore {
  constructor(private readonly redisClientService: RedisClientService) {}

  async storePendingVerification(
    input: StorePendingVerificationInput,
  ): Promise<void> {
    const client = await this.redisClientService.getReadyClient();

    const nowMs = Date.now();
    const otpKey = `otp:email_verify:${input.userId}`;
    const tokenKey = `auth:verify_status:${input.verificationTokenHash}`;

    const otpRecord: StoredOtpRecord = {
      otp_hash: input.otpHash,
      attempts: 0,
      max_attempts: input.maxAttempts,
      cooldown_until: nowMs + input.resendCooldownSeconds * 1000,
      expires_at: nowMs + input.otpTtlSeconds * 1000,
      consumed: false,
    };

    const tokenRecord = {
      userId: input.userId,
      createdAt: new Date(nowMs).toISOString(),
    };

    const results = await client
      .multi()
      .set(otpKey, JSON.stringify(otpRecord), "EX", input.otpTtlSeconds)
      .set(tokenKey, JSON.stringify(tokenRecord), "EX", input.otpTtlSeconds)
      .exec();

    if (!results) {
      throw new Error("Redis transaction returned null result.");
    }

    for (const [err] of results) {
      if (err) {
        throw err;
      }
    }
  }

  async clearResendCooldown(userId: string): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const otpKey = `otp:email_verify:${userId}`;

    await client.eval(CLEAR_RESEND_COOLDOWN_LUA, 1, otpKey);
  }

  async verifyAndReserveOtp(
    input: VerifyAndReserveOtpInput,
  ): Promise<VerifyAndReserveOtpStatus> {
    const client = await this.redisClientService.getReadyClient();

    const otpKey = `otp:email_verify:${input.userId}`;
    const lockKey = `otp:email_verify:lock:${input.userId}`;
    const nowMs = Date.now();

    const rawResult: unknown = await client.eval(
      VERIFY_AND_RESERVE_OTP_LUA,
      2,
      otpKey,
      lockKey,
      input.submittedOtpHash,
      input.lockToken,
      String(input.lockTtlMs),
      String(nowMs),
    );

    return this.parseVerifyStatus(rawResult);
  }

  async consumeVerifiedOtp(userId: string, lockToken: string): Promise<void> {
    const client = await this.redisClientService.getReadyClient();

    const otpKey = `otp:email_verify:${userId}`;
    const lockKey = `otp:email_verify:lock:${userId}`;

    await client.eval(CONSUME_VERIFIED_OTP_LUA, 2, otpKey, lockKey, lockToken);
  }

  async releaseOtpReservation(
    userId: string,
    lockToken: string,
  ): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    const lockKey = `otp:email_verify:lock:${userId}`;

    await client.eval(RELEASE_OTP_RESERVATION_LUA, 1, lockKey, lockToken);
  }

  async issueResendOtp(
    input: IssueResendOtpInput,
  ): Promise<IssueResendOtpOutcome> {
    const client = await this.redisClientService.getReadyClient();
    const otpKey = `otp:email_verify:${input.userId}`;
    const resendQuotaKey = `otp:email_verify:resend:${input.userId}`;
    const lockKey = `otp:email_verify:lock:${input.userId}`;
    const nowMs = Date.now();

    const rawResult: unknown = await client.eval(
      ISSUE_RESEND_OTP_LUA,
      3,
      otpKey,
      resendQuotaKey,
      lockKey,
      input.otpHash,
      input.issuanceId,
      String(input.otpTtlSeconds),
      String(input.resendCooldownSeconds),
      String(input.maxAttempts),
      String(input.maxResendsPerHour),
      String(input.hourlyWindowSeconds),
      String(nowMs),
    );

    return this.parseIssueResendOutcome(rawResult);
  }

  async rollbackResendOtp(
    userId: string,
    expectedOtpHash: string,
    expectedIssuanceId: string,
  ): Promise<RollbackResendOtpStatus> {
    const client = await this.redisClientService.getReadyClient();
    const otpKey = `otp:email_verify:${userId}`;
    const resendQuotaKey = `otp:email_verify:resend:${userId}`;

    const rawResult: unknown = await client.eval(
      ROLLBACK_RESEND_OTP_LUA,
      2,
      otpKey,
      resendQuotaKey,
      expectedOtpHash,
      expectedIssuanceId,
    );

    return this.parseRollbackResendStatus(rawResult);
  }

  async getVerificationStatusToken(
    tokenHash: string,
  ): Promise<VerificationTokenResolution | null> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = `auth:verify_status:${tokenHash}`;

    const rawToken = await client.get(tokenKey);
    if (typeof rawToken !== "string" || rawToken.length === 0) {
      return null;
    }

    const userId = this.extractUserIdFromTokenJson(rawToken);
    if (!userId) {
      return null;
    }

    let resendCooldownUntilMs: number | null = null;
    const rawOtp = await client.get(`otp:email_verify:${userId}`);
    if (typeof rawOtp === "string" && rawOtp.length > 0) {
      resendCooldownUntilMs = this.extractCooldownFromOtpJson(rawOtp);
    }

    return {
      userId,
      resendCooldownUntilMs,
    };
  }

  async consumeVerificationStatusToken(tokenHash: string): Promise<boolean> {
    const client = await this.redisClientService.getReadyClient();
    const tokenKey = `auth:verify_status:${tokenHash}`;

    const deletedCount: unknown = await client.eval(
      CONSUME_VERIFICATION_TOKEN_LUA,
      1,
      tokenKey,
    );

    return deletedCount === 1;
  }

  async clearPendingVerification(userId: string): Promise<void> {
    const client = await this.redisClientService.getReadyClient();
    await client.del(
      `otp:email_verify:${userId}`,
      `otp:email_verify:lock:${userId}`,
      `otp:email_verify:resend:${userId}`,
    );
  }

  private extractUserIdFromTokenJson(raw: string): string | null {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "userId" in parsed &&
        typeof parsed.userId === "string" &&
        parsed.userId.length > 0
      ) {
        return parsed.userId;
      }
      return null;
    } catch {
      return null;
    }
  }

  private extractCooldownFromOtpJson(raw: string): number | null {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "cooldown_until" in parsed &&
        typeof parsed.cooldown_until === "number" &&
        Number.isFinite(parsed.cooldown_until)
      ) {
        return parsed.cooldown_until;
      }
      return null;
    } catch {
      return null;
    }
  }

  private parseIssueResendOutcome(result: unknown): IssueResendOtpOutcome {
    if (
      result === "ISSUED" ||
      result === "IN_PROGRESS" ||
      result === "CONSUMED"
    ) {
      return { status: result };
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

    throw new Error("Unexpected Redis resend OTP script result.");
  }

  private parseRollbackResendStatus(result: unknown): RollbackResendOtpStatus {
    switch (result) {
      case "ROLLED_BACK":
      case "MISMATCHED_ISSUANCE":
      case "ALREADY_CONSUMED":
      case "NO_RECORD":
        return result;
      default:
        throw new Error("Unexpected Redis resend rollback script result.");
    }
  }

  private parseVerifyStatus(result: unknown): VerifyAndReserveOtpStatus {
    switch (result) {
      case "RESERVED":
      case "MISSING":
      case "EXPIRED":
      case "CONSUMED":
      case "MISMATCH":
      case "ATTEMPT_LIMIT_REACHED":
      case "LIMIT_EXCEEDED":
      case "IN_PROGRESS":
        return result;
      default:
        throw new Error("Unexpected Redis OTP verification script result.");
    }
  }
}
