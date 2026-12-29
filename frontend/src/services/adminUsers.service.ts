import { buildAdminListUsersQueryObject } from '../schemas/adminUsers.schemas';
import type {
  AdminListUsersParams,
  AdminListUsersResult,
  AdminPaginatedApiSuccessEnvelope,
  AdminReactivateUserResult,
  AdminSuspendUserRequest,
  AdminSuspendUserResult,
  AdminUserSummaryItem,
} from '../types/adminUsers.types';
import type { ApiSuccessEnvelope } from '../types/auth.types';
import { apiClient, normalizeApiError } from './api';

export const adminUsersService = {
  async listUsers(params: AdminListUsersParams): Promise<AdminListUsersResult> {
    try {
      const response = await apiClient.get<
        AdminPaginatedApiSuccessEnvelope<AdminUserSummaryItem[]>
      >('/admin/users', {
        params: buildAdminListUsersQueryObject(params),
      });

      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async suspendUser(
    userId: string,
    payload?: AdminSuspendUserRequest,
  ): Promise<AdminSuspendUserResult> {
    try {
      const trimmedReason = payload?.reason?.trim();
      const body =
        trimmedReason && trimmedReason.length > 0
          ? { reason: trimmedReason }
          : {};

      const response = await apiClient.post<
        ApiSuccessEnvelope<AdminSuspendUserResult>
      >(`/admin/users/${encodeURIComponent(userId)}/suspend`, body);

      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async reactivateUser(userId: string): Promise<AdminReactivateUserResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AdminReactivateUserResult>
      >(`/admin/users/${encodeURIComponent(userId)}/reactivate`);

      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },
};
