import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ADMIN_DEFAULT_LIMIT,
  ADMIN_DEFAULT_PAGE,
  normalizeAdminListUsersParams,
} from '../schemas/adminUsers.schemas';
import { extractValidationDetails } from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import { adminUsersService } from '../services/adminUsers.service';
import type {
  AdminListUsersParams,
  AdminListUsersResult,
  AdminReactivateUserResult,
  AdminSuspendUserResult,
  AdminUserSummaryItem,
} from '../types/adminUsers.types';
import { ACCOUNT_STATUS, USER_ROLE } from '../types/auth.types';

export const DEFAULT_ADMIN_LIST_PARAMS: AdminListUsersParams = {
  page: ADMIN_DEFAULT_PAGE,
  limit: ADMIN_DEFAULT_LIMIT,
  role: '',
  status: '',
  q: '',
  sortBy: 'createdAt',
  sortOrder: 'desc',
};

export const adminUsersKeys = {
  all: ['admin-users'] as const,
  lists: () => [...adminUsersKeys.all, 'list'] as const,
  list: (params: AdminListUsersParams) =>
    [...adminUsersKeys.lists(), normalizeAdminListUsersParams(params)] as const,
};

export function useAdminUsersListQuery(params: AdminListUsersParams) {
  const normalized = normalizeAdminListUsersParams(params);

  return useQuery<AdminListUsersResult, ApiServiceError>({
    queryKey: adminUsersKeys.list(normalized),
    queryFn: () => adminUsersService.listUsers(normalized),
    placeholderData: keepPreviousData,
  });
}

export function useSuspendAdminUserMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    AdminSuspendUserResult,
    ApiServiceError,
    { userId: string; reason?: string }
  >({
    mutationFn: ({ userId, reason }) =>
      adminUsersService.suspendUser(userId, { reason }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminUsersKeys.lists(),
      });
    },
  });
}

export function useReactivateAdminUserMutation() {
  const queryClient = useQueryClient();

  return useMutation<AdminReactivateUserResult, ApiServiceError, string>({
    mutationFn: (userId: string) => adminUsersService.reactivateUser(userId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminUsersKeys.lists(),
      });
    },
  });
}

export function canSuspendAdminTarget(
  user: AdminUserSummaryItem,
  currentAdminId?: string | null,
): boolean {
  return (
    user.role === USER_ROLE.USER &&
    user.id !== currentAdminId &&
    user.status !== ACCOUNT_STATUS.BLOCKED
  );
}

export function canReactivateAdminTarget(
  user: AdminUserSummaryItem,
  currentAdminId?: string | null,
): boolean {
  return (
    user.role === USER_ROLE.USER &&
    user.id !== currentAdminId &&
    (user.status === ACCOUNT_STATUS.BLOCKED ||
      user.status === ACCOUNT_STATUS.INACTIVE)
  );
}

export function mapAdminUsersErrorMessage(
  error: unknown,
  fallbackMessage: string,
): string {
  if (error instanceof ApiServiceError) {
    if (error.code === 'VALIDATION_ERROR') {
      const issues = extractValidationDetails(error.details);
      if (issues[0]?.message) {
        return issues[0].message;
      }
    }
    if (error.message && error.message.trim().length > 0) {
      return error.message;
    }
  }

  return fallbackMessage;
}

export function formatAdminUserDisplayName(user: AdminUserSummaryItem): string {
  const displayName = user.profile?.displayName?.trim();
  if (displayName && displayName.length > 0) {
    return displayName;
  }
  return 'Unnamed user';
}
