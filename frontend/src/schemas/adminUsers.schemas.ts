import { z } from 'zod';
import type { AdminListUsersParams } from '../types/adminUsers.types';

export const ADMIN_DEFAULT_PAGE = 1;
export const ADMIN_DEFAULT_LIMIT = 20;
export const ADMIN_MAX_LIMIT = 50;
export const ADMIN_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
export const ADMIN_SEARCH_MAX_LENGTH = 100;
export const ADMIN_SUSPEND_REASON_MAX_LENGTH = 500;

export const adminSuspendUserFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(
      ADMIN_SUSPEND_REASON_MAX_LENGTH,
      `Suspension reason must not exceed ${ADMIN_SUSPEND_REASON_MAX_LENGTH} characters.`,
    ),
});

export type AdminSuspendUserFormValues = z.infer<
  typeof adminSuspendUserFormSchema
>;

export function normalizeAdminListUsersParams(
  params: AdminListUsersParams,
): AdminListUsersParams {
  const safePage =
    Number.isInteger(params.page) && params.page >= 1
      ? params.page
      : ADMIN_DEFAULT_PAGE;
  const safeLimit =
    Number.isInteger(params.limit) && params.limit >= 1
      ? Math.min(params.limit, ADMIN_MAX_LIMIT)
      : ADMIN_DEFAULT_LIMIT;
  const trimmedSearch =
    typeof params.q === 'string'
      ? params.q.trim().slice(0, ADMIN_SEARCH_MAX_LENGTH)
      : '';

  return {
    page: safePage,
    limit: safeLimit,
    role: params.role || '',
    status: params.status || '',
    q: trimmedSearch,
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
  };
}

export function buildAdminListUsersQueryObject(
  params: AdminListUsersParams,
): Record<string, string | number> {
  const normalized = normalizeAdminListUsersParams(params);
  const query: Record<string, string | number> = {
    page: normalized.page,
    limit: normalized.limit,
    sortBy: normalized.sortBy,
    sortOrder: normalized.sortOrder,
  };

  if (normalized.role) {
    query.role = normalized.role;
  }

  if (normalized.status) {
    query.status = normalized.status;
  }

  if (normalized.q && normalized.q.length > 0) {
    query.q = normalized.q;
  }

  return query;
}
