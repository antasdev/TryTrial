import type { AccountStatus, ApiMeta, UserRole } from './auth.types';

export type AdminUserSortField = 'createdAt' | 'status' | 'role';
export type AdminSortOrder = 'asc' | 'desc';

export interface AdminUserProfileSummary {
  userName: string;
  displayName: string;
}

/** Exact item shape returned inside GET /api/v1/admin/users data[] */
export interface AdminUserSummaryItem {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  blockedAt: string | null;
  blockedBy: string | null;
  createdAt: string;
  profile: AdminUserProfileSummary | null;
}

/** Exact pagination object returned by GET /api/v1/admin/users */
export interface AdminPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface AdminPaginatedApiSuccessEnvelope<T> {
  success: true;
  data: T;
  pagination: AdminPaginationMeta;
  meta: ApiMeta;
}

export interface AdminListUsersParams {
  page: number;
  limit: number;
  role?: UserRole | '';
  status?: AccountStatus | '';
  q?: string;
  sortBy: AdminUserSortField;
  sortOrder: AdminSortOrder;
}

export interface AdminListUsersResult {
  items: AdminUserSummaryItem[];
  pagination: AdminPaginationMeta;
}

export interface AdminSuspendUserRequest {
  reason?: string;
}

export interface AdminSuspendUserResult {
  userId: string;
  status: 'BLOCKED';
  blockedAt: string;
  blockedBy: string;
}

export interface AdminReactivateUserResult {
  userId: string;
  status: 'ACTIVE';
}
