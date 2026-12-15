import type Redis from "ioredis";
import { RedisAuthSessionStore } from "./redis-auth-session.store";
import type { RedisClientService } from "./redis-client.service";

describe("RedisAuthSessionStore", () => {
  let mockClient: {
    get: jest.Mock<Promise<string | null>, [string]>;
    eval: jest.Mock<Promise<unknown>, [string, number, ...string[]]>;
  };
  let redisClientService: Pick<RedisClientService, "getReadyClient">;
  let store: RedisAuthSessionStore;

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
    store = new RedisAuthSessionStore(
      redisClientService as RedisClientService,
    );
  });

  it("stores an active refresh session and tracks the user family set atomically in Redis", async () => {
    mockClient.eval.mockResolvedValueOnce("OK");

    await store.storeRefreshSession({
      userId: "user-123",
      familyId: "family-456",
      refreshTokenHash: "hmac-sha256-refresh-hash",
      ttlSeconds: 604800,
    });

    expect(redisClientService.getReadyClient).toHaveBeenCalledTimes(1);
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("SADD", KEYS[2], ARGV[3])'),
      3,
      "auth:refresh:user-123:family-456",
      "auth:user_families:user-123",
      "auth:revoked_user:user-123",
      expect.any(String),
      "604800",
      "family-456",
      "0",
    );
    const evalCall = mockClient.eval.mock.calls[0];
    const storedRecord = JSON.parse(String(evalCall?.[5])) as Record<
      string,
      unknown
    >;
    expect(storedRecord).toMatchObject({
      token_hash: "hmac-sha256-refresh-hash",
      user_id: "user-123",
      family_id: "family-456",
      status: "ACTIVE",
    });
    expect(typeof storedRecord.created_at).toBe("string");
    expect(typeof storedRecord.expires_at).toBe("string");
    expect(typeof storedRecord.expires_at_ms).toBe("number");
  });

  it("propagates Redis errors when storing a refresh session fails", async () => {
    mockClient.eval
      .mockResolvedValueOnce("OK")
      .mockRejectedValueOnce(new Error("ECONNRESET"));

    await store.storeRefreshSession({
      userId: "user-123",
      familyId: "family-warm",
      refreshTokenHash: "warm-hash",
      ttlSeconds: 604800,
    });

    await expect(
      store.storeRefreshSession({
        userId: "user-123",
        familyId: "family-456",
        refreshTokenHash: "hmac-sha256-refresh-hash",
        ttlSeconds: 604800,
      }),
    ).rejects.toThrow("ECONNRESET");
  });

  it("executes atomic Lua rotation with reuse detection and enforces single-winner concurrency", async () => {
    const sessionMap = new Map<string, string>();
    const familySet = new Map<string, Set<string>>();

    mockClient.eval.mockImplementation(
      (
        script: string,
        _numKeys: number,
        key1: string,
        key2: string,
        _key3: string,
        ...args: string[]
      ) => {
        if (script.includes('redis.call("SADD", KEYS[2], ARGV[3])')) {
          sessionMap.set(key1, args[0]);
          const set = familySet.get(key2) ?? new Set<string>();
          set.add(args[2]);
          familySet.set(key2, set);
          return Promise.resolve("OK");
        }

        if (script.includes('return "ROTATED"')) {
          const raw = sessionMap.get(key1);
          if (!raw) return Promise.resolve("MISSING");
          const parsed = JSON.parse(raw) as {
            token_hash: string;
            status: string;
            expires_at_ms?: number;
          };
          if (parsed.status !== "ACTIVE") {
            return Promise.resolve("REUSE_DETECTED");
          }
          if (
            parsed.expires_at_ms !== undefined &&
            parsed.expires_at_ms <= Number(args[3])
          ) {
            sessionMap.delete(key1);
            return Promise.resolve("EXPIRED");
          }
          if (parsed.token_hash !== args[0]) {
            sessionMap.set(
              key1,
              JSON.stringify({
                ...parsed,
                status: "REVOKED",
                token_hash: "",
              }),
            );
            familySet.get(key2)?.delete(args[6]);
            return Promise.resolve("REUSE_DETECTED");
          }
          sessionMap.set(
            key1,
            JSON.stringify({
              ...parsed,
              token_hash: args[1],
              status: "ACTIVE",
              expires_at: args[5],
              expires_at_ms: Number(args[3]) + Number(args[2]) * 1000,
            }),
          );
          return Promise.resolve("ROTATED");
        }

        return Promise.resolve("OK");
      },
    );

    await store.storeRefreshSession({
      userId: "user-123",
      familyId: "family-1",
      refreshTokenHash: "hash-t1",
      ttlSeconds: 604800,
    });

    const [firstOutcome, secondOutcome] = await Promise.all([
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t1",
        newRefreshTokenHash: "hash-t2-a",
        ttlSeconds: 604800,
      }),
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t1",
        newRefreshTokenHash: "hash-t2-b",
        ttlSeconds: 604800,
      }),
    ]);

    expect([firstOutcome, secondOutcome].sort()).toEqual([
      "REUSE_DETECTED",
      "ROTATED",
    ]);

    await expect(
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t2-a",
        newRefreshTokenHash: "hash-t3",
        ttlSeconds: 604800,
      }),
    ).resolves.toBe("REUSE_DETECTED");

    const luaCall = mockClient.eval.mock.calls.find((call) =>
      String(call[0]).includes("ROTATED"),
    );
    expect(String(luaCall?.[0])).toContain("KEEPTTL");
    expect(String(luaCall?.[0])).toContain("REUSE_DETECTED");
    expect(String(luaCall?.[0])).not.toContain('redis.call("KEYS"');
  });

  it("handles MISSING, EXPIRED, and unexpected Redis results in rotateRefreshSession", async () => {
    mockClient.eval
      .mockResolvedValueOnce("MISSING")
      .mockResolvedValueOnce("EXPIRED")
      .mockResolvedValueOnce("UNEXPECTED_VALUE");

    await expect(
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t1",
        newRefreshTokenHash: "hash-t2",
        ttlSeconds: 604800,
      }),
    ).resolves.toBe("MISSING");

    await expect(
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t1",
        newRefreshTokenHash: "hash-t2",
        ttlSeconds: 604800,
      }),
    ).resolves.toBe("EXPIRED");

    await expect(
      store.rotateRefreshSession({
        userId: "user-123",
        familyId: "family-1",
        currentRefreshTokenHash: "hash-t1",
        newRefreshTokenHash: "hash-t2",
        ttlSeconds: 604800,
      }),
    ).rejects.toThrow("Unexpected Redis refresh token rotation result.");
  });

  it("revokes a session family or all user sessions via indexed Redis sets without wildcards", async () => {
    mockClient.eval.mockResolvedValue("OK");

    await store.revokeRefreshSessionFamily("user-123", "family-1");
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("DEL", KEYS[1])'),
      2,
      "auth:refresh:user-123:family-1",
      "auth:user_families:user-123",
      "family-1",
    );

    await store.revokeAllUserSessions({
      userId: "user-123",
      currentFamilyId: "family-2",
      accessRevocationTtlSeconds: 900,
      revokedBeforeMs: 1700000005000,
    });
    expect(mockClient.eval).toHaveBeenLastCalledWith(
      expect.stringContaining('redis.call("SMEMBERS", KEYS[1])'),
      2,
      "auth:user_families:user-123",
      "auth:revoked_user:user-123",
      "auth:refresh:user-123:",
      "family-2",
      "900",
      "1700000005000",
    );
    const revokeAllScript = String(mockClient.eval.mock.calls.at(-1)?.[0] ?? "");
    expect(revokeAllScript).not.toContain('redis.call("KEYS"');
    expect(revokeAllScript).not.toContain('redis.call("SCAN"');
  });

  it("checks timestamp-based auth:revoked_user:<userId> in Redis and propagates connection errors", async () => {
    mockClient.get
      .mockResolvedValueOnce("1700000005000")
      .mockResolvedValueOnce("1700000005000")
      .mockResolvedValueOnce("1700000005000")
      .mockResolvedValueOnce("1")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("Redis unavailable"));

    await expect(store.isUserRevoked("user-123", 1700000004000)).resolves.toBe(
      true,
    );
    await expect(store.isUserRevoked("user-123", 1700000005000)).resolves.toBe(
      true,
    );
    await expect(store.isUserRevoked("user-123", 1700000005001)).resolves.toBe(
      false,
    );
    await expect(store.isUserRevoked("user-123", 1700000009999)).resolves.toBe(
      true,
    );
    expect(mockClient.get).toHaveBeenCalledWith("auth:revoked_user:user-123");

    await expect(store.isUserRevoked("user-123")).resolves.toBe(false);
    await expect(store.isUserRevoked("user-123")).rejects.toThrow(
      "Redis unavailable",
    );
  });

  it("returns REVOKED from storeRefreshSession if a concurrent reset revoked the user", async () => {
    mockClient.eval.mockResolvedValueOnce("REVOKED");

    await expect(
      store.storeRefreshSession({
        userId: "user-123",
        familyId: "family-456",
        refreshTokenHash: "hash",
        ttlSeconds: 604800,
        expectedRevokedBeforeMs: 1700000000000,
      }),
    ).resolves.toBe("REVOKED");
  });
});
