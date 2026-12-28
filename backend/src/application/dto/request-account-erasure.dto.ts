import { AccountStatus } from "../../domain/enums/account-status.enum";

export interface RequestAccountErasureCommand {
  userId: string;
}

export interface RequestAccountErasureResult {
  status: AccountStatus.INACTIVE;
  erasureStatus: "PENDING";
  erasureRequestedAt: string;
  erasureScheduledAt: string;
  erasureActionToken: string;
}
