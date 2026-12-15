import { AccountStatus } from "../../domain/enums/account-status.enum";

export interface VerificationStatusCommand {
  verificationToken: string;
}

export interface VerificationStatusResult {
  status: AccountStatus;
  isVerified: boolean;
  emailVerifiedAt: string | null;
  resendAvailableAt: string | null;
}
