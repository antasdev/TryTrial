import type { RedisClientService } from "./redis-client.service";
import { RedisOAuthStateStore } from "./redis-oauth-state.store";

describe("RedisOAuthStateStore", () => {
  const clientMock = {
    set: jest.fn(),
    eval: jest.fn(),
  };

  const redisClientServiceMock = {
    getReadyClient: jest.fn().mockResolvedValue(clientMock),
  } as unknown as RedisClientService;

  let store: RedisOAuthStateStore;

  beforeEach(() => {
    jest.clearAllMocks();
    store = new RedisOAuthStateStore(redisClientServiceMock);
  });

  it("stores hashed OAuth state with EX TTL", async () => {
    clientMock.set.mockResolvedValueOnce("OK");

    await store.storeState({
      stateHash: "state-hash-1",
      nonceHash: "nonce-hash-1",
      codeVerifier: "verifier-1",
      cookieBindingHash: "cookie-hash-1",
      redirectPath: "/passport",
      ttlSeconds: 600,
    });

    expect(clientMock.set).toHaveBeenCalledWith(
      "auth:oauth:google:state:state-hash-1",
      JSON.stringify({
        nonce_hash: "nonce-hash-1",
        code_verifier: "verifier-1",
        cookie_binding_hash: "cookie-hash-1",
        redirect_path: "/passport",
      }),
      "EX",
      600,
    );
  });

  it("atomically consumes state via Lua and returns null on replay or malformed JSON", async () => {
    clientMock.eval.mockResolvedValueOnce(
      JSON.stringify({
        nonce_hash: "nonce-hash-1",
        code_verifier: "verifier-1",
        cookie_binding_hash: "cookie-hash-1",
        redirect_path: "/passport",
      }),
    );

    const consumed = await store.consumeState("state-hash-1");
    expect(consumed).toEqual({
      nonceHash: "nonce-hash-1",
      codeVerifier: "verifier-1",
      cookieBindingHash: "cookie-hash-1",
      redirectPath: "/passport",
    });

    clientMock.eval.mockResolvedValueOnce(null);
    await expect(store.consumeState("state-hash-1")).resolves.toBeNull();

    clientMock.eval.mockResolvedValueOnce("{bad-json");
    await expect(store.consumeState("state-hash-1")).resolves.toBeNull();
  });
});
