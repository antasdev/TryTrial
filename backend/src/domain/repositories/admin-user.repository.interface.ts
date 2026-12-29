import type { AccountStatus } from "../enums/account-status.enum";
import type { UserRole } from "../enums/user-role.enum";

export const ADMIN_USER_REPOSITORY = Symbol("ADMIN_USER_REPOSITORY");

export type AdminUserSortField = "createdAt" | "status" | "role";
export type AdminSortOrder = "asc" | "desc";

export interface AdminListUsersFilter {
  page: number;
  limit: number;
  role?: UserRole;
  status?: AccountStatus;
  search?: string;
  sortBy: AdminUserSortField;
  sortOrder: AdminSortOrder;
}

export interface AdminListedUserProfileSummary {
  userName: string;
  displayName: string;
}

export interface AdminListedUserRecord {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  blockedAt: Date | null;
  blockedBy: string | null;
  createdAt: Date;
  profile: AdminListedUserProfileSummary | null;
}

export interface AdminListUsersPageResult {
  items: AdminListedUserRecord[];
  totalItems: number;
}

export interface AdminSuspendUserInput {
  targetUserId: string;
  adminUserId: string;
  blockedAt: Date;
}

export interface AdminSuspendUserResult {
  userId: string;
  status: AccountStatus.BLOCKED;
  blockedAt: Date;
  blockedBy: string;
}

export interface AdminReactivateUserInput {
  targetUserId: string;
}

export interface AdminReactivateUserResult {
  userId: string;
  status: AccountStatus.ACTIVE;
}

export interface IAdminUserRepository {
  listUsers(filter: AdminListUsersFilter): Promise<AdminListUsersPageResult>;
  suspendUser(input: AdminSuspendUserInput): Promise<AdminSuspendUserResult>;
  reactivateUser(
    input: AdminReactivateUserInput,
  ): Promise<AdminReactivateUserResult>;
}
