import type Redis from "ioredis";
import type { RedisClientService } from "./redis-client.service";
import { RedisPasswordResetStore } from "./redis-password-reset.store";

describe("RedisPasswordResetStore", () => {
  let mockClient: {
    eval: jest.Mock<Promise<unknown>, [string, number, ...string[]]>;
  };
  let redisClientService: Pick<RedisClientService, "getReadyClient">;
  let store: RedisPasswordResetStore;

  beforeEach(() => {
    mockClient = {
      eval: jest.fn<Promise<unknown>, [string, number, ...string[]]>(),
    };
    redisClientService = {
      getReadyClient: jest.fn(() =>
        Promise.resolve(mockClient as unknown as Redis),
      ),
    };
    store = new RedisPasswordResetStore(
      redisClientService as RedisClientService,
    );
  });

  it("enforces cooldown and hourly quota in dedicated auth:password_reset keys", async () => {
    mockClient.eval.mockResolvedValueOnce("ALLOWED");
    const allowed = await store.checkAndRecordCooldown({
      emailHash: "emailhash123",
      cooldownSeconds: 60,
      maxRequestsPerHour: 5,
      hourlyWindowSeconds: 3600,
    });
    expect(allowed).toEqual({ status: "ALLOWED" });
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.any(String),
      2,
      "auth:password_reset:cooldown:emailhash123",
      "auth:password_reset:quota:emailhash123",
      "60",
      "5",
      "3600",
    );

    mockClient.eval.mockResolvedValueOnce("COOLDOWN_ACTIVE:45");
    await expect(
      store.checkAndRecordCooldown({
        emailHash: "emailhash123",
        cooldownSeconds: 60,
        maxRequestsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({ status: "COOLDOWN_ACTIVE", retryAfterSeconds: 45 });

    mockClient.eval.mockResolvedValueOnce("HOURLY_LIMIT_EXCEEDED:1200");
    await expect(
      store.checkAndRecordCooldown({
        emailHash: "emailhash123",
        cooldownSeconds: 60,
        maxRequestsPerHour: 5,
        hourlyWindowSeconds: 3600,
      }),
    ).resolves.toEqual({
      status: "HOURLY_LIMIT_EXCEEDED",
      retryAfterSeconds: 1200,
    });
  });

  it("issues, reserves, releases, and consumes reset tokens in dedicated namespace", async () => {
    mockClient.eval.mockResolvedValueOnce("OK");
    await store.issueResetToken({
      userId: "user-1",
      emailHash: "emailhash",
      tokenHash: "tokhash1",
      ttlSeconds: 900,
    });
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      2,
      "auth:password_reset:token:tokhash1",
      "auth:password_reset:user:user-1",
      expect.stringContaining('"status":"PENDING"'),
      "tokhash1",
      "900",
      "auth:password_reset:token:",
      "auth:password_reset:lock:",
    );

    mockClient.eval.mockResolvedValueOnce("RESERVED:user-1");
    await expect(
      store.reserveResetToken({
        tokenHash: "tokhash1",
        lockToken: "lock-1",
        lockTtlMs: 15000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: "user-1" });

    mockClient.eval.mockResolvedValueOnce(1);
    await expect(
      store.confirmResetTokenReservation("tokhash1", "lock-1"),
    ).resolves.toBe(true);

    mockClient.eval.mockResolvedValueOnce("OK");
    await store.releaseResetTokenReservation("tokhash1", "lock-1");
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      2,
      "auth:password_reset:token:tokhash1",
      "auth:password_reset:lock:tokhash1",
      "lock-1",
    );

    mockClient.eval.mockResolvedValueOnce(1);
    await expect(
      store.consumeResetToken("tokhash1", "user-1", "lock-1"),
    ).resolves.toBe(true);
    const consumeCall = mockClient.eval.mock.calls.at(-1);
    expect(String(consumeCall?.[0])).toContain(
      'tostring(record.lock_token or "") ~= tostring(ARGV[2])',
    );
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      3,
      "auth:password_reset:token:tokhash1",
      "auth:password_reset:user:user-1",
      "auth:password_reset:lock:tokhash1",
      "tokhash1",
      "lock-1",
      expect.any(String),
    );
  });

  it("rolls back issued token without deleting cooldown or quota keys", async () => {
    mockClient.eval.mockResolvedValueOnce("ROLLED_BACK");

    await store.rollbackIssuedToken("tokhash1", "user-1", "emailhash1");

    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.not.stringContaining("DECR"),
      2,
      "auth:password_reset:token:tokhash1",
      "auth:password_reset:user:user-1",
      "tokhash1",
    );
  });
});
