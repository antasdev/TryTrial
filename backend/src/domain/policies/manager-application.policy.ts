import type { ManagerApplicationEntity } from "../entities/manager-application.entity";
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

export const MANAGER_APPLICATION_COOLDOWN_DAYS = 30;
export const MANAGER_APPLICATION_COOLDOWN_MS =
  MANAGER_APPLICATION_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export function computeManagerApplicationEligibleAt(reviewedAt: Date): Date {
  return new Date(reviewedAt.getTime() + MANAGER_APPLICATION_COOLDOWN_MS);
}

export function resolveRejectionCooldownEligibleAt(
  applications: ReadonlyArray<
    Pick<ManagerApplicationEntity, "status" | "reviewedAt">
  >,
): Date | null {
  const latest = applications[0];
  if (
    latest &&
    latest.status === ManagerApplicationStatus.REJECTED &&
    latest.reviewedAt !== null
  ) {
    return computeManagerApplicationEligibleAt(latest.reviewedAt);
  }
  return null;
}

export function assertApplicantAccountIsActive(input: {
  status: AccountStatus;
  erasureCompletedAt: Date | null;
}): void {
  if (input.erasureCompletedAt !== null) {
    throw new AccessTokenUnauthorizedException();
  }

  switch (input.status) {
    case AccountStatus.ACTIVE:
      return;
    case AccountStatus.BLOCKED:
      throw new AccountSuspendedException();
    case AccountStatus.INACTIVE:
      throw new AccountInactiveException();
    case AccountStatus.PENDING_VERIFICATION:
      throw new AccountNotVerifiedException();
  }
}

export function assertUserCanSubmitManagerApplication(input: {
  accountStatus: AccountStatus;
  erasureCompletedAt: Date | null;
  hasActiveManagerMembership: boolean;
  hasPendingApplication: boolean;
  latestRejectedReviewedAt: Date | null;
  now?: Date;
}): void {
  assertApplicantAccountIsActive({
    status: input.accountStatus,
    erasureCompletedAt: input.erasureCompletedAt,
  });

  if (input.hasActiveManagerMembership) {
    throw new AlreadyClubManagerException();
  }

  if (input.hasPendingApplication) {
    throw new ManagerApplicationPendingException();
  }

  if (input.latestRejectedReviewedAt !== null) {
    const eligibleAt = computeManagerApplicationEligibleAt(
      input.latestRejectedReviewedAt,
    );
    const now = input.now ?? new Date();
    if (now.getTime() < eligibleAt.getTime()) {
      throw new ManagerApplicationCooldownException(eligibleAt);
    }
  }
}

export function assertManagerApplicationIsPending(
  status: ManagerApplicationStatus,
): void {
  if (status !== ManagerApplicationStatus.PENDING) {
    throw new InvalidApplicationStateException();
  }
}
