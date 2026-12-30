import { AccountStatus } from "../enums/account-status.enum";
import { ManagerApplicationStatus } from "../enums/manager-application-status.enum";
import {
  AccessTokenUnauthorizedException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
  AlreadyClubManagerException,
  InvalidApplicationStateException,
  ManagerApplicationCooldownException,
  ManagerApplicationPendingException,
} from "../exceptions/domain.exception";
import {
  assertManagerApplicationIsPending,
  assertUserCanSubmitManagerApplication,
  computeManagerApplicationEligibleAt,
  MANAGER_APPLICATION_COOLDOWN_MS,
  resolveRejectionCooldownEligibleAt,
} from "./manager-application.policy";

describe("manager-application.policy", () => {
  const now = new Date("2026-12-30T10:00:00.000Z");

  it("permits eligible active user with expired (>30d) prior rejection", () => {
    const thirtyOneDaysAgo = new Date(
      now.getTime() - (MANAGER_APPLICATION_COOLDOWN_MS + 60_000),
    );

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: thirtyOneDaysAgo,
        now,
      }),
    ).not.toThrow();
  });

  it("enforces active account status, active manager exclusion, pending uniqueness, and 30d cooldown", () => {
    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.BLOCKED,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(AccountSuspendedException);

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.INACTIVE,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(AccountInactiveException);

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.PENDING_VERIFICATION,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(AccountNotVerifiedException);

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: new Date("2026-12-01T00:00:00.000Z"),
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(AccessTokenUnauthorizedException);

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveManagerMembership: true,
        hasPendingApplication: false,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(AlreadyClubManagerException);

    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: true,
        latestRejectedReviewedAt: null,
        now,
      }),
    ).toThrow(ManagerApplicationPendingException);

    const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
    expect(() =>
      assertUserCanSubmitManagerApplication({
        accountStatus: AccountStatus.ACTIVE,
        erasureCompletedAt: null,
        hasActiveManagerMembership: false,
        hasPendingApplication: false,
        latestRejectedReviewedAt: fiveDaysAgo,
        now,
      }),
    ).toThrow(ManagerApplicationCooldownException);
  });

  it("resolves cooldown eligibility only when the latest application is REJECTED", () => {
    const reviewedAt = new Date("2026-12-20T00:00:00.000Z");

    expect(
      resolveRejectionCooldownEligibleAt([
        { status: ManagerApplicationStatus.REJECTED, reviewedAt },
      ]),
    ).toEqual(computeManagerApplicationEligibleAt(reviewedAt));

    expect(
      resolveRejectionCooldownEligibleAt([
        { status: ManagerApplicationStatus.APPROVED, reviewedAt: now },
        { status: ManagerApplicationStatus.REJECTED, reviewedAt },
      ]),
    ).toBeNull();
  });

  it("rejects state transitions when application is no longer PENDING", () => {
    expect(() =>
      assertManagerApplicationIsPending(ManagerApplicationStatus.PENDING),
    ).not.toThrow();
    expect(() =>
      assertManagerApplicationIsPending(ManagerApplicationStatus.APPROVED),
    ).toThrow(InvalidApplicationStateException);
    expect(() =>
      assertManagerApplicationIsPending(ManagerApplicationStatus.REJECTED),
    ).toThrow(InvalidApplicationStateException);
  });
});
