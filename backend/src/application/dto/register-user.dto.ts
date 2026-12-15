import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";

export interface RegisterUserCommand {
  email: string;
  password: string;
  userName: string;
  displayName: string;
}

export interface RegisterUserResult {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  verificationToken: string;
  verificationTokenExpiresInSeconds: number;
  otpSent: boolean;
  otpExpiresInSeconds: number;
  resendCooldownSeconds: number;
}
