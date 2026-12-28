import type { ErasureLifecycleStatus } from "../../domain/policies/account-lifecycle.policy";

export interface GetAccountErasureStatusCommand {
  erasureActionToken: string;
}

export interface GetAccountErasureStatusResult {
  erasureStatus: ErasureLifecycleStatus;
  erasureRequestedAt: string | null;
  erasureScheduledAt: string | null;
  erasureCancelledAt: string | null;
  erasureCompletedAt: string | null;
}
