import type Redis from "ioredis";
import type { RedisClientService } from "./redis-client.service";
import { RedisVerificationStore } from "./redis-verification.store";

interface MockPipeline {
  set: jest.Mock<MockPipeline, [string, string, string, number]>;
  exec: jest.Mock<Promise<Array<[Error | null, unknown]> | null>, []>;
}

describe("RedisVerificationStore", () => {
  let mockClient: {
    get: jest.Mock<Promise<string | null>, [string]>;
    set: jest.Mock<Promise<string>, [string, string, string, ...unknown[]]>;
    del: jest.Mock<Promise<number>, string[]>;
    eval: jest.Mock<Promise<unknown>, [string, number, ...string[]]>;
    multi: jest.Mock<MockPipeline, []>;
    pipeline: MockPipeline;
  };
  let redisClientService: Pick<RedisClientService, "getReadyClient">;
  let store: RedisVerificationStore;

  beforeEach(() => {
    const pipeline: MockPipeline = {
      set: jest.fn<MockPipeline, [string, string, string, number]>(),
      exec: jest
        .fn<Promise<Array<[Error | null, unknown]> | null>, []>()
        .mockResolvedValue([
          [null, "OK"],
          [null, "OK"],
        ]),
    };
    pipeline.set.mockReturnValue(pipeline);

    mockClient = {
      get: jest.fn<Promise<string | null>, [string]>(),
      set: jest
        .fn<Promise<string>, [string, string, string, ...unknown[]]>()
        .mockResolvedValue("OK"),
      del: jest.fn<Promise<number>, string[]>().mockResolvedValue(3),
      eval: jest.fn<Promise<unknown>, [string, number, ...string[]]>(),
      multi: jest.fn<MockPipeline, []>().mockReturnValue(pipeline),
      pipeline,
    };

    redisClientService = {
      getReadyClient: jest.fn(() =>
        Promise.resolve(mockClient as unknown as Redis),
      ),
    };

    store = new RedisVerificationStore(
      redisClientService as RedisClientService,
    );
  });

  it("stores OTP and verification token hashes in Redis with 600s TTL and expected payload", async () => {
    await store.storePendingVerification({
      userId: "user-123",
      otpHash: "hmac-otp-hash",
      verificationTokenHash: "sha256-token-hash",
      otpTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5,
    });

    expect(redisClientService.getReadyClient).toHaveBeenCalledTimes(1);
    expect(mockClient.multi).toHaveBeenCalledTimes(1);

    const firstCall = mockClient.pipeline.set.mock.calls[0];
    expect(firstCall?.[0]).toBe("otp:email_verify:user-123");
    expect(firstCall?.[2]).toBe("EX");
    expect(firstCall?.[3]).toBe(600);
    const otpPayload = JSON.parse(firstCall?.[1] ?? "{}") as Record<
      string,
      unknown
    >;
    expect(otpPayload).toMatchObject({
      otp_hash: "hmac-otp-hash",
      attempts: 0,
      max_attempts: 5,
      consumed: false,
    });
    expect(typeof otpPayload.cooldown_until).toBe("number");
    expect(typeof otpPayload.expires_at).toBe("number");

    const secondCall = mockClient.pipeline.set.mock.calls[1];
    expect(secondCall?.[0]).toBe("auth:verify_status:sha256-token-hash");
    expect(secondCall?.[2]).toBe("EX");
    expect(secondCall?.[3]).toBe(600);
    const tokenPayload = JSON.parse(secondCall?.[1] ?? "{}") as Record<
      string,
      unknown
    >;
    expect(tokenPayload.userId).toBe("user-123");
  });

  it("clears resend cooldown atomically via Lua script preserving fields and TTL, and handles missing or corrupted records safely", async () => {
    mockClient.eval
      .mockResolvedValueOnce("OK")
      .mockResolvedValueOnce("MISSING")
      .mockResolvedValueOnce("CORRUPTED");

    await expect(store.clearResendCooldown("user-123")).resolves.toBeUndefined();
    await expect(store.clearResendCooldown("missing-user")).resolves.toBeUndefined();
    await expect(store.clearResendCooldown("corrupt-user")).resolves.toBeUndefined();

    expect(mockClient.get).not.toHaveBeenCalled();
    expect(mockClient.set).not.toHaveBeenCalled();
    expect(mockClient.eval).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("record.cooldown_until = 0"),
      1,
      "otp:email_verify:user-123",
    );
    const luaScript = String(mockClient.eval.mock.calls[0]?.[0] ?? "");
    expect(luaScript).toContain("pcall(cjson.decode, raw)");
    expect(luaScript).toContain('redis.call("PTTL", KEYS[1])');
    expect(luaScript).toContain('"KEEPTTL"');
    expect(luaScript).toContain('redis.call("DEL", KEYS[1])');
  });

  it("propagates Redis transaction and command failures", async () => {
    mockClient.pipeline.exec.mockResolvedValueOnce([
      [new Error("ERR command error"), null],
    ]);

    await expect(
      store.storePendingVerification({
        userId: "user-123",
        otpHash: "hmac-otp-hash",
        verificationTokenHash: "sha256-token-hash",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      }),
    ).rejects.toThrow("ERR command error");

    mockClient.pipeline.exec.mockResolvedValueOnce(null);
    await expect(
      store.storePendingVerification({
        userId: "user-123",
        otpHash: "hmac-otp-hash",
        verificationTokenHash: "sha256-token-hash",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
      }),
    ).rejects.toThrow("Redis transaction returned null result.");

    mockClient.eval.mockRejectedValueOnce(new Error("Redis write timeout"));
    await expect(store.clearResendCooldown("user-123")).rejects.toThrow(
      "Redis write timeout",
    );
  });

  it("executes atomic Lua verify-and-reserve, consume, and release scripts safely", async () => {
    mockClient.eval.mockResolvedValueOnce("RESERVED");
    const status = await store.verifyAndReserveOtp({
      userId: "user-123",
      submittedOtpHash: "hmac-hash",
      lockToken: "lock-abc",
      lockTtlMs: 10_000,
    });

    expect(status).toBe("RESERVED");
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("SET", KEYS[2], ARGV[2], "PX"'),
      2,
      "otp:email_verify:user-123",
      "otp:email_verify:lock:user-123",
      "hmac-hash",
      "lock-abc",
      "10000",
      expect.stringMatching(/^\d+$/),
    );

    mockClient.eval.mockResolvedValueOnce("OK");
    await store.consumeVerifiedOtp("user-123", "lock-abc");
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining("record.consumed = true"),
      2,
      "otp:email_verify:user-123",
      "otp:email_verify:lock:user-123",
      "lock-abc",
    );

    mockClient.eval.mockResolvedValueOnce(1);
    await store.releaseOtpReservation("user-123", "lock-abc");
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("DEL", KEYS[1])'),
      1,
      "otp:email_verify:lock:user-123",
      "lock-abc",
    );

    mockClient.eval.mockResolvedValueOnce("UNEXPECTED_RESULT");
    await expect(
      store.verifyAndReserveOtp({
        userId: "user-123",
        submittedOtpHash: "hmac-hash",
        lockToken: "lock-abc",
        lockTtlMs: 10_000,
      }),
    ).rejects.toThrow("Unexpected Redis OTP verification script result.");

    // Verify all Lua scripts calling cjson.decode wrap it in pcall
    const executedScripts = mockClient.eval.mock.calls.map((c) => String(c[0]));
    expect(executedScripts.length).toBeGreaterThanOrEqual(4);
    for (const script of executedScripts) {
      if (script.includes("cjson.decode")) {
        expect(script).toContain("pcall(cjson.decode, raw)");
      }
    }
  });

  it("executes atomic Lua resend OTP issuance preserving hourly quota TTL and issuance-specific rollback", async () => {
    mockClient.eval.mockResolvedValueOnce("ISSUED");
    await expect(
      store.issueResendOtp({
        userId: "user-123",
        otpHash: "new-hmac",
        issuanceId: "issuance-xyz",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
        maxResendsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({ status: "ISSUED" });

    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining("if newCount == 1 then"),
      3,
      "otp:email_verify:user-123",
      "otp:email_verify:resend:user-123",
      "otp:email_verify:lock:user-123",
      "new-hmac",
      "issuance-xyz",
      "600",
      "60",
      "5",
      "5",
      "3600",
      expect.stringMatching(/^\d+$/),
    );

    mockClient.eval.mockResolvedValueOnce("COOLDOWN_ACTIVE:42");
    await expect(
      store.issueResendOtp({
        userId: "user-123",
        otpHash: "new-hmac",
        issuanceId: "issuance-xyz",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
        maxResendsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({ status: "COOLDOWN_ACTIVE", retryAfterSeconds: 42 });

    mockClient.eval.mockResolvedValueOnce("HOURLY_LIMIT_EXCEEDED:1800");
    await expect(
      store.issueResendOtp({
        userId: "user-123",
        otpHash: "new-hmac",
        issuanceId: "issuance-xyz",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
        maxResendsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({
      status: "HOURLY_LIMIT_EXCEEDED",
      retryAfterSeconds: 1800,
    });

    mockClient.eval.mockResolvedValueOnce("IN_PROGRESS");
    await expect(
      store.issueResendOtp({
        userId: "user-123",
        otpHash: "new-hmac",
        issuanceId: "issuance-xyz",
        otpTtlSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 5,
        maxResendsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({ status: "IN_PROGRESS" });

    mockClient.eval.mockResolvedValueOnce("ROLLED_BACK");
    await expect(
      store.rollbackResendOtp("user-123", "new-hmac", "issuance-xyz"),
    ).resolves.toBe("ROLLED_BACK");
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.stringContaining("tostring(record.issuance_id or"),
      2,
      "otp:email_verify:user-123",
      "otp:email_verify:resend:user-123",
      "new-hmac",
      "issuance-xyz",
    );

    mockClient.eval.mockResolvedValueOnce("MISMATCHED_ISSUANCE");
    await expect(
      store.rollbackResendOtp("user-123", "stale-hmac", "stale-issuance"),
    ).resolves.toBe("MISMATCHED_ISSUANCE");
  });

  it("reads verification token without consuming or extending TTL, then atomically consumes via Lua DEL", async () => {
    mockClient.get
      .mockResolvedValueOnce(
        JSON.stringify({
          userId: "user-123",
          createdAt: "2026-12-14T12:00:00.000Z",
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          otp_hash: "hmac-hash",
          attempts: 0,
          max_attempts: 5,
          cooldown_until: 1800000060000,
          expires_at: 1800000600000,
          consumed: false,
        }),
      );

    await expect(
      store.getVerificationStatusToken("sha256-token-hash"),
    ).resolves.toEqual({
      userId: "user-123",
      resendCooldownUntilMs: 1800000060000,
    });
    expect(mockClient.get).toHaveBeenNthCalledWith(
      1,
      "auth:verify_status:sha256-token-hash",
    );
    expect(mockClient.get).toHaveBeenNthCalledWith(
      2,
      "otp:email_verify:user-123",
    );
    expect(mockClient.eval).not.toHaveBeenCalled();
    expect(mockClient.set).not.toHaveBeenCalled();

    mockClient.get.mockResolvedValueOnce(null);
    await expect(
      store.getVerificationStatusToken("missing-or-used-hash"),
    ).resolves.toBeNull();

    mockClient.get.mockResolvedValueOnce("{bad-json");
    await expect(
      store.getVerificationStatusToken("corrupt-hash"),
    ).resolves.toBeNull();

    mockClient.eval.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    await expect(
      store.consumeVerificationStatusToken("sha256-token-hash"),
    ).resolves.toBe(true);
    await expect(
      store.consumeVerificationStatusToken("sha256-token-hash"),
    ).resolves.toBe(false);
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("DEL", KEYS[1])'),
      1,
      "auth:verify_status:sha256-token-hash",
    );
  });

  it("handles malformed-record outcomes safely across Lua script branches", async () => {
    mockClient.eval
      .mockResolvedValueOnce("MISSING")
      .mockResolvedValueOnce("CORRUPTED")
      .mockResolvedValueOnce("NO_RECORD");

    await expect(
      store.verifyAndReserveOtp({
        userId: "user-corrupt",
        submittedOtpHash: "hmac-hash",
        lockToken: "lock-1",
        lockTtlMs: 10_000,
      }),
    ).resolves.toBe("MISSING");
    await expect(
      store.consumeVerifiedOtp("user-corrupt", "lock-1"),
    ).resolves.toBeUndefined();
    await expect(
      store.rollbackResendOtp("user-corrupt", "hmac-hash", "iss-1"),
    ).resolves.toBe("NO_RECORD");

    for (const call of mockClient.eval.mock.calls) {
      const script = String(call[0]);
      expect(script).toContain("pcall(cjson.decode, raw)");
    }
  });

  it("clears pending OTP verification keys for a user", async () => {
    await store.clearPendingVerification("user-123");

    expect(mockClient.del).toHaveBeenCalledWith(
      "otp:email_verify:user-123",
      "otp:email_verify:lock:user-123",
      "otp:email_verify:resend:user-123",
    );
  });
});
