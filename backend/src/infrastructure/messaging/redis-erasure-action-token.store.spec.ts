import type Redis from "ioredis";
import type { RedisClientService } from "./redis-client.service";
import { RedisErasureActionTokenStore } from "./redis-erasure-action-token.store";

describe("RedisErasureActionTokenStore", () => {
  let mockClient: {
    get: jest.Mock<Promise<string | null>, [string]>;
    eval: jest.Mock<Promise<unknown>, [string, number, ...string[]]>;
  };
  let redisClientService: Pick<RedisClientService, "getReadyClient">;
  let store: RedisErasureActionTokenStore;

  beforeEach(() => {
    mockClient = {
      get: jest.fn<Promise<string | null>, [string]>(),
      eval: jest.fn<Promise<unknown>, [string, number, ...string[]]>(),
    };
    redisClientService = {
      getReadyClient: jest.fn(() =>
        Promise.resolve(mockClient as unknown as Redis),
      ),
    };
    store = new RedisErasureActionTokenStore(
      redisClientService as RedisClientService,
    );
  });

  it("creates token associations with default 900s TTL in auth:erasure_action namespace", async () => {
    mockClient.eval.mockResolvedValueOnce("OK");

    await store.createToken({
      userId: "user-1",
      tokenHash: "hash-abc",
    });

    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.any(String),
      2,
      "auth:erasure_action:hash-abc",
      "auth:erasure_action:lock:hash-abc",
      expect.stringContaining('"user_id":"user-1"'),
      "900",
    );
  });

  it("rejects empty inputs or non-positive TTLs/lockTtlMs", async () => {
    await expect(
      store.createToken({ userId: "   ", tokenHash: "hash-abc" }),
    ).rejects.toThrow("userId is required.");

    await expect(
      store.createToken({ userId: "user-1", tokenHash: "" }),
    ).rejects.toThrow("tokenHash is required.");

    await expect(
      store.createToken({
        userId: "user-1",
        tokenHash: "hash-abc",
        ttlSeconds: 0,
      }),
    ).rejects.toThrow("ttlSeconds must be a positive integer.");

    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-abc",
        lockToken: "lock-1",
        lockTtlMs: -1,
      }),
    ).rejects.toThrow("lockTtlMs must be a positive integer.");
  });

  it("finds valid tokens without modifying Redis and rejects missing, corrupted, or expired payloads", async () => {
    mockClient.get.mockResolvedValueOnce(
      JSON.stringify({
        user_id: "user-1",
        issued_at_ms: Date.now() - 1000,
        expires_at_ms: Date.now() + 60_000,
      }),
    );

    await expect(store.findToken("hash-abc")).resolves.toEqual({
      userId: "user-1",
    });
    expect(mockClient.eval).not.toHaveBeenCalled();

    mockClient.get.mockResolvedValueOnce(null);
    await expect(store.findToken("hash-missing")).resolves.toBeNull();

    mockClient.get.mockResolvedValueOnce("{bad-json");
    await expect(store.findToken("hash-corrupt")).resolves.toBeNull();

    mockClient.get.mockResolvedValueOnce(
      JSON.stringify({
        user_id: "user-1",
        expires_at_ms: Date.now() - 10,
      }),
    );
    await expect(store.findToken("hash-expired")).resolves.toBeNull();

    await expect(store.findToken("   ")).resolves.toBeNull();
  });

  it("maps Lua outcomes for reserveForCancellation, commitReservation, and releaseReservation", async () => {
    mockClient.eval.mockResolvedValueOnce("RESERVED:user-1");
    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-1",
        lockToken: "lock-1",
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: "user-1" });
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      2,
      "auth:erasure_action:hash-1",
      "auth:erasure_action:lock:hash-1",
      "lock-1",
      "15000",
      expect.any(String),
    );

    mockClient.eval.mockResolvedValueOnce("IN_PROGRESS");
    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-1",
        lockToken: "lock-2",
      }),
    ).resolves.toEqual({ status: "IN_PROGRESS" });

    mockClient.eval.mockResolvedValueOnce("EXPIRED");
    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-1",
        lockToken: "lock-2",
      }),
    ).resolves.toEqual({ status: "EXPIRED" });

    mockClient.eval.mockResolvedValueOnce("MISSING");
    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-1",
        lockToken: "lock-2",
      }),
    ).resolves.toEqual({ status: "MISSING" });

    mockClient.eval.mockResolvedValueOnce(1);
    await expect(
      store.commitReservation({ tokenHash: "hash-1", lockToken: "lock-1" }),
    ).resolves.toBe(true);

    mockClient.eval.mockResolvedValueOnce(0);
    await expect(
      store.commitReservation({ tokenHash: "hash-1", lockToken: "lock-wrong" }),
    ).resolves.toBe(false);

    mockClient.eval.mockResolvedValueOnce(1);
    await expect(
      store.releaseReservation({ tokenHash: "hash-1", lockToken: "lock-1" }),
    ).resolves.toBe(true);

    mockClient.eval.mockResolvedValueOnce(0);
    await expect(
      store.releaseReservation({ tokenHash: "hash-1", lockToken: "lock-wrong" }),
    ).resolves.toBe(false);

    mockClient.eval.mockResolvedValueOnce(1);
    await expect(
      store.renewReservation({
        tokenHash: "hash-1",
        lockToken: "lock-1",
        lockTtlMs: 15000,
      }),
    ).resolves.toBe(true);

    mockClient.eval.mockResolvedValueOnce(0);
    await expect(
      store.renewReservation({
        tokenHash: "hash-1",
        lockToken: "lock-wrong",
      }),
    ).resolves.toBe(false);

    await expect(
      store.renewReservation({
        tokenHash: "hash-1",
        lockToken: "lock-1",
        lockTtlMs: 0,
      }),
    ).rejects.toThrow("lockTtlMs must be a positive integer.");
  });
});
