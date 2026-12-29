import { AccountStatus } from "../enums/account-status.enum";
import { UserRole } from "../enums/user-role.enum";
import {
  AccountAlreadyVerifiedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
  ForbiddenActionException,
  InvalidAccountStateException,
} from "../exceptions/domain.exception";

export interface AccountErasureLifecycleSnapshot {
  status: AccountStatus;
  erasureRequestedAt?: Date | null;
  erasureScheduledAt?: Date | null;
  erasureCompletedAt?: Date | null;
}

export interface AccountLoginLifecycleSnapshot
  extends AccountErasureLifecycleSnapshot {
  emailVerifiedAt: Date | null;
}

export const ACCOUNT_ERASURE_GRACE_PERIOD_DAYS = 30;
export const ACCOUNT_ERASURE_GRACE_PERIOD_MS =
  ACCOUNT_ERASURE_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

export type ErasureLifecycleStatus = "PENDING" | "CANCELLED" | "COMPLETED";

export interface AccountErasureTimestampsSnapshot {
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCancelledAt: Date | null;
  erasureCompletedAt: Date | null;
}

export function resolveAccountErasureStatus(
  snapshot: AccountErasureTimestampsSnapshot,
): ErasureLifecycleStatus | null {
  if (snapshot.erasureCompletedAt !== null) {
    return "COMPLETED";
  }

  if (snapshot.erasureCancelledAt !== null) {
    return "CANCELLED";
  }

  if (snapshot.erasureRequestedAt !== null) {
    return "PENDING";
  }

  return null;
}

export function computeErasureScheduledAt(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + ACCOUNT_ERASURE_GRACE_PERIOD_MS);
}

/**
 * Enforces that an account is neither blocked nor inactive (distinguishing an
 * active 30-day erasure grace period from permanent inactivity).
 */
export function assertAccountNotSuspendedOrInactive(
  account: AccountErasureLifecycleSnapshot,
  nowMs: number = Date.now(),
): void {
  if (account.status === AccountStatus.BLOCKED) {
    throw new AccountSuspendedException();
  }

  if (account.status === AccountStatus.INACTIVE) {
    if (
      account.erasureRequestedAt &&
      !account.erasureCompletedAt &&
      account.erasureScheduledAt &&
      account.erasureScheduledAt.getTime() > nowMs
    ) {
      throw new AccountErasurePendingException(
        account.erasureRequestedAt,
        account.erasureScheduledAt,
      );
    }

    throw new AccountInactiveException();
  }
}


export function assertAccountCanLogin(
  account: AccountLoginLifecycleSnapshot,
  nowMs: number = Date.now(),
): void {
  assertAccountNotSuspendedOrInactive(account, nowMs);

  if (
    account.status === AccountStatus.PENDING_VERIFICATION ||
    account.emailVerifiedAt === null
  ) {
    throw new AccountNotVerifiedException();
  }
}

/**
 * Enforces that an account is still eligible for email verification or OTP
 * resend (must be PENDING_VERIFICATION rather than ACTIVE, BLOCKED, or INACTIVE).
 */
export function assertAccountPendingVerification(
  account: AccountErasureLifecycleSnapshot,
  nowMs: number = Date.now(),
): void {
  assertAccountNotSuspendedOrInactive(account, nowMs);

  if (account.status === AccountStatus.ACTIVE) {
    throw new AccountAlreadyVerifiedException();
  }
}

export interface AdminSuspendEligibilitySnapshot {
  userId: string;
  role: UserRole;
  status: AccountStatus;
  erasureCompletedAt: Date | null;
}

export interface AdminReactivateEligibilitySnapshot {
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureCancelledAt: Date | null;
  erasureCompletedAt: Date | null;
}

/**
 * Enforces administrative suspension rules: USER targets only, no self-suspension,
 * no already-suspended targets, and no permanently erased accounts.
 */
export function assertAdminCanSuspendUser(
  target: AdminSuspendEligibilitySnapshot,
  actingAdminUserId: string,
): void {
  if (target.userId === actingAdminUserId) {
    throw new ForbiddenActionException(
      "Administrators cannot suspend their own account.",
    );
  }

  if (target.role !== UserRole.USER) {
    throw new ForbiddenActionException(
      "Only USER accounts can be suspended via this operation.",
    );
  }

  if (target.status === AccountStatus.BLOCKED) {
    throw new InvalidAccountStateException("User account is already suspended.");
  }

  if (target.erasureCompletedAt !== null) {
    throw new InvalidAccountStateException(
      "Cannot suspend an account whose erasure has already completed.",
    );
  }
}

/**
 * Enforces administrative reactivation rules: eligible BLOCKED or INACTIVE USER
 * accounts only, preserving pending/completed erasure and email verification rules.
 */
export function assertAdminCanReactivateUser(
  target: AdminReactivateEligibilitySnapshot,
): void {
  if (target.role !== UserRole.USER) {
    throw new ForbiddenActionException(
      "Only USER accounts can be reactivated via this operation.",
    );
  }

  if (target.erasureCompletedAt !== null) {
    throw new InvalidAccountStateException(
      "Cannot reactivate an account whose erasure has already completed.",
    );
  }

  if (target.erasureRequestedAt !== null && target.erasureCancelledAt === null) {
    throw new InvalidAccountStateException(
      "Cannot reactivate an account with a pending erasure request.",
    );
  }

  if (
    target.status === AccountStatus.PENDING_VERIFICATION ||
    target.emailVerifiedAt === null
  ) {
    throw new InvalidAccountStateException(
      "Cannot reactivate an account pending email verification.",
    );
  }

  if (
    target.status !== AccountStatus.BLOCKED &&
    target.status !== AccountStatus.INACTIVE
  ) {
    throw new InvalidAccountStateException("User account is already active.");
  }
}
