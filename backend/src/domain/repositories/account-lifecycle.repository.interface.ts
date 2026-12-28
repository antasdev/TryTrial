import { AccountStatus } from "../enums/account-status.enum";

export const ACCOUNT_LIFECYCLE_REPOSITORY = Symbol(
  "ACCOUNT_LIFECYCLE_REPOSITORY",
);

export interface DeactivateOwnAccountResult {
  userId: string;
  status: AccountStatus.INACTIVE;
}

export interface RequestAccountErasureInput {
  userId: string;
  requestedAt: Date;
  scheduledAt: Date;
}

export interface RequestAccountErasureResult {
  userId: string;
  status: AccountStatus.INACTIVE;
  erasureRequestedAt: Date;
  erasureScheduledAt: Date;
}

export interface AccountErasureStatusRecord {
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCancelledAt: Date | null;
  erasureCompletedAt: Date | null;
}

export interface CancelAccountErasureInput {
  userId: string;
  cancelledAt: Date;
  confirmReservation?: () => Promise<boolean>;
}

export interface CancelAccountErasureResult {
  userId: string;
  accountStatus: AccountStatus;
  erasureCancelledAt: Date;
}

export interface IAccountLifecycleRepository {
  deactivateOwnAccount(userId: string): Promise<DeactivateOwnAccountResult>;
  requestAccountErasure(
    input: RequestAccountErasureInput,
  ): Promise<RequestAccountErasureResult>;
  findErasureStatusByUserId(
    userId: string,
  ): Promise<AccountErasureStatusRecord | null>;
  cancelAccountErasure(
    input: CancelAccountErasureInput,
  ): Promise<CancelAccountErasureResult>;
}
