import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";

export interface AuthenticateAccessTokenCommand {
  accessToken: string | undefined;
}

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
}
