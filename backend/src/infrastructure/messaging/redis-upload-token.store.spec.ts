import type { RedisClientService } from "./redis-client.service";
import { RedisUploadTokenStore } from "./redis-upload-token.store";

describe("RedisUploadTokenStore", () => {
  let setMock: jest.Mock;
  let redisClientService: Pick<RedisClientService, "getReadyClient">;
  let store: RedisUploadTokenStore;

  beforeEach(() => {
    setMock = jest.fn();
    redisClientService = {
      getReadyClient: jest.fn().mockResolvedValue({
        set: setMock,
      }),
    };
    store = new RedisUploadTokenStore(
      redisClientService as RedisClientService,
    );
  });

  it("atomically consumes jti once using SET NX EX and rejects replay", async () => {
    setMock.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);

    const first = await store.consumeOnce({
      jti: "jti-uuid-1",
      userId: "user-1",
      expiresInSeconds: 250,
    });
    const replay = await store.consumeOnce({
      jti: "jti-uuid-1",
      userId: "user-1",
      expiresInSeconds: 250,
    });

    expect(first).toBe(true);
    expect(replay).toBe(false);
    expect(setMock).toHaveBeenCalledWith(
      "upload:consumed_jti:jti-uuid-1",
      "user-1",
      "EX",
      250,
      "NX",
    );
  });

  it("returns false for empty jti or userId without calling Redis", async () => {
    await expect(
      store.consumeOnce({ jti: "", userId: "user-1", expiresInSeconds: 10 }),
    ).resolves.toBe(false);
    expect(redisClientService.getReadyClient).not.toHaveBeenCalled();
  });
});
