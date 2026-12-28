import { InMemoryErasureActionTokenStore } from "../fakes/in-memory-erasure-action-token.store";

describe("InMemoryErasureActionTokenStore (Fake Contract Parity)", () => {
  let store: InMemoryErasureActionTokenStore;

  beforeEach(() => {
    store = new InMemoryErasureActionTokenStore();
  });

  afterEach(() => {
    jest.useRealTimers();
    store.reset();
  });

  it("creates tokens with 900s default TTL and supports non-consuming findToken", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-23T10:00:00.000Z") });

    await store.createToken({
      userId: "user-1",
      tokenHash: "hash-1",
    });

    await expect(store.findToken("hash-1")).resolves.toEqual({
      userId: "user-1",
    });
    await expect(store.findToken("hash-1")).resolves.toEqual({
      userId: "user-1",
    });

    jest.advanceTimersByTime(899_000);
    await expect(store.findToken("hash-1")).resolves.toEqual({
      userId: "user-1",
    });

    jest.advanceTimersByTime(1_000);
    await expect(store.findToken("hash-1")).resolves.toBeNull();
    await expect(
      store.reserveForCancellation({ tokenHash: "hash-1", lockToken: "lock-1" }),
    ).resolves.toEqual({ status: "EXPIRED" });
  });

  it("handles atomic reservation, concurrent rejection, release after failure, commit, and lease expiry", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-23T10:00:00.000Z") });

    await expect(store.findToken("missing")).resolves.toBeNull();
    await expect(
      store.reserveForCancellation({ tokenHash: "missing", lockToken: "lock-1" }),
    ).resolves.toEqual({ status: "MISSING" });

    await store.createToken({
      userId: "user-1",
      tokenHash: "hash-2",
      ttlSeconds: 900,
    });

    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-2",
        lockToken: "lock-1",
        lockTtlMs: 5_000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: "user-1" });

    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-2",
        lockToken: "lock-2",
      }),
    ).resolves.toEqual({ status: "IN_PROGRESS" });

    // Release on DB failure leaves token intact
    await expect(
      store.releaseReservation({ tokenHash: "hash-2", lockToken: "wrong-lock" }),
    ).resolves.toBe(false);
    await expect(
      store.releaseReservation({ tokenHash: "hash-2", lockToken: "lock-1" }),
    ).resolves.toBe(true);

    // Reserve with short lease and simulate lease expiry recovery
    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-2",
        lockToken: "lock-2",
        lockTtlMs: 1_000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: "user-1" });

    jest.advanceTimersByTime(1_000);

    await expect(
      store.commitReservation({ tokenHash: "hash-2", lockToken: "lock-2" }),
    ).resolves.toBe(false);

    await expect(
      store.reserveForCancellation({
        tokenHash: "hash-2",
        lockToken: "lock-3",
        lockTtlMs: 5_000,
      }),
    ).resolves.toEqual({ status: "RESERVED", userId: "user-1" });

    // Lease renewal extends TTL only for the matching owner
    await expect(
      store.renewReservation({
        tokenHash: "hash-2",
        lockToken: "wrong-lock",
        lockTtlMs: 5_000,
      }),
    ).resolves.toBe(false);
    jest.advanceTimersByTime(4_000);
    await expect(
      store.renewReservation({
        tokenHash: "hash-2",
        lockToken: "lock-3",
        lockTtlMs: 5_000,
      }),
    ).resolves.toBe(true);
    jest.advanceTimersByTime(3_000);

    await expect(
      store.commitReservation({ tokenHash: "hash-2", lockToken: "lock-3" }),
    ).resolves.toBe(true);

    await expect(store.findToken("hash-2")).resolves.toBeNull();
    await expect(
      store.commitReservation({ tokenHash: "hash-2", lockToken: "lock-3" }),
    ).resolves.toBe(false);
  });
});
