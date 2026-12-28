import { AccountStatus } from "../enums/account-status.enum";
import {
  AccountAlreadyVerifiedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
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
