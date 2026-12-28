import { AccountStatus } from "../enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
} from "../exceptions/domain.exception";
import {
  ACCOUNT_ERASURE_GRACE_PERIOD_DAYS,
  assertAccountCanLogin,
  assertAccountNotSuspendedOrInactive,
  assertAccountPendingVerification,
  computeErasureScheduledAt,
  resolveAccountErasureStatus,
} from "./account-lifecycle.policy";

describe("account-lifecycle.policy", () => {
  const nowMs = new Date("2026-12-17T10:00:00.000Z").getTime();
  const erasureRequestedAt = new Date("2026-12-10T10:00:00.000Z");
  const futureScheduledAt = new Date("2027-01-09T10:00:00.000Z");
  const pastScheduledAt = new Date("2026-12-16T10:00:00.000Z");
  const verifiedAt = new Date("2026-12-01T10:00:00.000Z");

  describe("assertAccountNotSuspendedOrInactive", () => {
    it("allows ACTIVE and PENDING_VERIFICATION accounts", () => {
      expect(() =>
        assertAccountNotSuspendedOrInactive(
          { status: AccountStatus.ACTIVE },
          nowMs,
        ),
      ).not.toThrow();
      expect(() =>
        assertAccountNotSuspendedOrInactive(
          { status: AccountStatus.PENDING_VERIFICATION },
          nowMs,
        ),
      ).not.toThrow();
    });

    it("throws AccountSuspendedException for BLOCKED accounts", () => {
      expect(() =>
        assertAccountNotSuspendedOrInactive(
          { status: AccountStatus.BLOCKED },
          nowMs,
        ),
      ).toThrow(AccountSuspendedException);
    });

    it("throws AccountErasurePendingException for INACTIVE accounts within an active grace period", () => {
      expect(() =>
        assertAccountNotSuspendedOrInactive(
          {
            status: AccountStatus.INACTIVE,
            erasureRequestedAt,
            erasureScheduledAt: futureScheduledAt,
            erasureCompletedAt: null,
          },
          nowMs,
        ),
      ).toThrow(AccountErasurePendingException);
    });

    it("throws AccountInactiveException when erasure is absent, expired, or already completed", () => {
      expect(() =>
        assertAccountNotSuspendedOrInactive(
          { status: AccountStatus.INACTIVE },
          nowMs,
        ),
      ).toThrow(AccountInactiveException);

      expect(() =>
        assertAccountNotSuspendedOrInactive(
          {
            status: AccountStatus.INACTIVE,
            erasureRequestedAt,
            erasureScheduledAt: pastScheduledAt,
            erasureCompletedAt: null,
          },
          nowMs,
        ),
      ).toThrow(AccountInactiveException);

      expect(() =>
        assertAccountNotSuspendedOrInactive(
          {
            status: AccountStatus.INACTIVE,
            erasureRequestedAt,
            erasureScheduledAt: futureScheduledAt,
            erasureCompletedAt: new Date("2026-12-12T10:00:00.000Z"),
          },
          nowMs,
        ),
      ).toThrow(AccountInactiveException);
    });
  });

  describe("assertAccountCanLogin", () => {
    it("allows verified ACTIVE accounts", () => {
      expect(() =>
        assertAccountCanLogin(
          { status: AccountStatus.ACTIVE, emailVerifiedAt: verifiedAt },
          nowMs,
        ),
      ).not.toThrow();
    });

    it("throws AccountNotVerifiedException for PENDING_VERIFICATION or unverified emailVerifiedAt", () => {
      expect(() =>
        assertAccountCanLogin(
          { status: AccountStatus.PENDING_VERIFICATION, emailVerifiedAt: null },
          nowMs,
        ),
      ).toThrow(AccountNotVerifiedException);

      expect(() =>
        assertAccountCanLogin(
          { status: AccountStatus.ACTIVE, emailVerifiedAt: null },
          nowMs,
        ),
      ).toThrow(AccountNotVerifiedException);
    });

    it("enforces BLOCKED and erasure grace-period checks before verification checks", () => {
      expect(() =>
        assertAccountCanLogin(
          { status: AccountStatus.BLOCKED, emailVerifiedAt: null },
          nowMs,
        ),
      ).toThrow(AccountSuspendedException);

      expect(() =>
        assertAccountCanLogin(
          {
            status: AccountStatus.INACTIVE,
            emailVerifiedAt: verifiedAt,
            erasureRequestedAt,
            erasureScheduledAt: futureScheduledAt,
            erasureCompletedAt: null,
          },
          nowMs,
        ),
      ).toThrow(AccountErasurePendingException);
    });
  });

  describe("assertAccountPendingVerification", () => {
    it("allows PENDING_VERIFICATION accounts", () => {
      expect(() =>
        assertAccountPendingVerification(
          { status: AccountStatus.PENDING_VERIFICATION },
          nowMs,
        ),
      ).not.toThrow();
    });

    it("throws AccountAlreadyVerifiedException for ACTIVE accounts", () => {
      expect(() =>
        assertAccountPendingVerification(
          { status: AccountStatus.ACTIVE },
          nowMs,
        ),
      ).toThrow(AccountAlreadyVerifiedException);
    });

    it("throws AccountSuspendedException or AccountInactiveException for non-pending blocked/inactive accounts", () => {
      expect(() =>
        assertAccountPendingVerification(
          { status: AccountStatus.BLOCKED },
          nowMs,
        ),
      ).toThrow(AccountSuspendedException);
      expect(() =>
        assertAccountPendingVerification(
          { status: AccountStatus.INACTIVE },
          nowMs,
        ),
      ).toThrow(AccountInactiveException);
    });
  });

  describe("computeErasureScheduledAt", () => {
    it("computes exact 30-day grace-period end timestamp", () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const scheduledAt = computeErasureScheduledAt(requestedAt);

      expect(ACCOUNT_ERASURE_GRACE_PERIOD_DAYS).toBe(30);
      expect(scheduledAt.toISOString()).toBe("2027-01-06T18:00:00.000Z");
    });
  });

  describe("resolveAccountErasureStatus", () => {
    it("resolves COMPLETED, CANCELLED, PENDING, or null consistently", () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const scheduledAt = new Date("2027-01-06T18:00:00.000Z");
      const cancelledAt = new Date("2026-12-10T18:00:00.000Z");
      const completedAt = new Date("2027-01-07T00:00:00.000Z");

      expect(
        resolveAccountErasureStatus({
          erasureRequestedAt: requestedAt,
          erasureScheduledAt: scheduledAt,
          erasureCancelledAt: null,
          erasureCompletedAt: null,
        }),
      ).toBe("PENDING");

      expect(
        resolveAccountErasureStatus({
          erasureRequestedAt: requestedAt,
          erasureScheduledAt: null,
          erasureCancelledAt: cancelledAt,
          erasureCompletedAt: null,
        }),
      ).toBe("CANCELLED");

      expect(
        resolveAccountErasureStatus({
          erasureRequestedAt: requestedAt,
          erasureScheduledAt: scheduledAt,
          erasureCancelledAt: null,
          erasureCompletedAt: completedAt,
        }),
      ).toBe("COMPLETED");

      expect(
        resolveAccountErasureStatus({
          erasureRequestedAt: null,
          erasureScheduledAt: null,
          erasureCancelledAt: null,
          erasureCompletedAt: null,
        }),
      ).toBeNull();
    });
  });
});
