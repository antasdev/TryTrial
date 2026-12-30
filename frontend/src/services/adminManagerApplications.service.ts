import type { ApiSuccessEnvelope } from '../types/auth.types';
import type {
  AdminListManagerApplicationsParams,
  AdminListManagerApplicationsResult,
  AdminManagerApplicationDetail,
  AdminManagerApplicationReviewResult,
  ClubPaginatedApiSuccessEnvelope,
  ManagerApplicationProofUrlResult,
} from '../types/club.types';
import { apiClient, normalizeApiError } from './api';

export const adminManagerApplicationsService = {
  async listApplications(
    params: AdminListManagerApplicationsParams,
  ): Promise<AdminListManagerApplicationsResult> {
    try {
      const query: Record<string, string | number> = {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        sortOrder: params.sortOrder ?? 'desc',
      };
      if (params.status) {
        query.status = params.status;
      }
      if (params.q?.trim()) {
        query.q = params.q.trim();
      }

      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<
          AdminListManagerApplicationsResult['items']
        >
      >('/admin/manager-applications', { params: query });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getApplicationDetail(
    applicationId: string,
  ): Promise<AdminManagerApplicationDetail> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<AdminManagerApplicationDetail>
      >(`/admin/manager-applications/${encodeURIComponent(applicationId)}`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getProofUrl(
    applicationId: string,
  ): Promise<ManagerApplicationProofUrlResult> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<ManagerApplicationProofUrlResult>
      >(`/manager-applications/${encodeURIComponent(applicationId)}/proof-url`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async approveApplication(
    applicationId: string,
  ): Promise<AdminManagerApplicationReviewResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AdminManagerApplicationReviewResult>
      >(
        `/admin/manager-applications/${encodeURIComponent(applicationId)}/approve`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async rejectApplication(
    applicationId: string,
    rejectionReason: string,
  ): Promise<AdminManagerApplicationReviewResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AdminManagerApplicationReviewResult>
      >(
        `/admin/manager-applications/${encodeURIComponent(applicationId)}/reject`,
        { rejectionReason: rejectionReason.trim() },
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },
};
