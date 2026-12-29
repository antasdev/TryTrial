import type { AccountStatus } from "../../domain/enums/account-status.enum";
import type { UserRole } from "../../domain/enums/user-role.enum";
import type {
  AdminSortOrder,
  AdminUserSortField,
} from "../../domain/repositories/admin-user.repository.interface";

export interface AdminListUsersCommand {
  page?: number;
  limit?: number;
  role?: UserRole;
  status?: AccountStatus;
  q?: string;
  sortBy?: AdminUserSortField;
  sortOrder?: AdminSortOrder;
}

export interface AdminPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface AdminUserSummaryItem {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  blockedAt: string | null;
  blockedBy: string | null;
  createdAt: string;
  profile: {
    userName: string;
    displayName: string;
  } | null;
}

export interface AdminListUsersResult {
  items: AdminUserSummaryItem[];
  pagination: AdminPaginationMeta;
}

export interface AdminSuspendUserCommand {
  targetUserId: string;
  adminUserId: string;
  reason?: string;
}

export interface AdminSuspendUserResponse {
  userId: string;
  status: AccountStatus.BLOCKED;
  blockedAt: string;
  blockedBy: string;
}

export interface AdminReactivateUserCommand {
  targetUserId: string;
  adminUserId: string;
}

export interface AdminReactivateUserResponse {
  userId: string;
  status: AccountStatus.ACTIVE;
}
