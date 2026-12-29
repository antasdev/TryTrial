import { AccountStatus } from "../enums/account-status.enum";
import { UserRole } from "../enums/user-role.enum";

export const ADMIN_SEED_REPOSITORY = Symbol("ADMIN_SEED_REPOSITORY");

export interface AdminSeedExistingUserRecord {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string | null;
}

export interface CreateSeedAdminInput {
  email: string;
  passwordHash: string;
  userNameCandidates: string[];
  displayName: string;
  emailVerifiedAt: Date;
}

export interface CreateSeedAdminResult {
  outcome: "CREATED" | "ALREADY_EXISTS";
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string | null;
}

export interface IAdminSeedRepository {
  findForSeedByEmail(
    email: string,
  ): Promise<AdminSeedExistingUserRecord | null>;
  createSeedAdmin(input: CreateSeedAdminInput): Promise<CreateSeedAdminResult>;
}
