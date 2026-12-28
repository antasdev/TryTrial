import type { AccountStatus } from "../../domain/enums/account-status.enum";

export interface CancelAccountErasureCommand {
  erasureActionToken: string;
}

export interface CancelAccountErasureResult {
  erasureStatus: "CANCELLED";
  erasureCancelledAt: string;
  accountStatus: AccountStatus;
}
