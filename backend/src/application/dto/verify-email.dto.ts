import { AccountStatus } from "../../domain/enums/account-status.enum";

export interface VerifyEmailCommand {
  email: string;
  otp: string;
}

export interface VerifyEmailResult {
  userId: string;
  status: AccountStatus;
  emailVerifiedAt: string;
}
