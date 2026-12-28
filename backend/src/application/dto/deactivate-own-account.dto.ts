import { AccountStatus } from "../../domain/enums/account-status.enum";

export interface DeactivateOwnAccountCommand {
  userId: string;
}

export interface DeactivateOwnAccountResult {
  status: AccountStatus.INACTIVE;
}
