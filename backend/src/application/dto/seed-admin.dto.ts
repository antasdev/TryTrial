import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";

export interface SeedAdminCommand {
  email: string | undefined;
  password: string | undefined;
  displayName?: string;
}

export interface SeedAdminResult {
  outcome: "CREATED" | "ALREADY_EXISTS";
  userId: string;
  email: string;
  role: UserRole.ADMIN;
  status: AccountStatus;
  userName: string | null;
}
