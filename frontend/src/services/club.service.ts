import axios from 'axios';
import type { ApiSuccessEnvelope } from '../types/auth.types';
import type {
  AcceptClubInvitationResult,
  AcceptClubManagerTransferResult,
  ApproveClubJoinRequestResult,
  ClubActiveMember,
  ClubDetail,
  ClubInvitation,
  ClubInvitationStatus,
  ClubJoinRequest,
  ClubJoinRequestQueueItem,
  ClubJoinRequestStatus,
  ClubManagerTransfer,
  ClubManagerTransferDetail,
  ClubMembership,
  ClubMembershipHistoryItem,
  ClubMembershipStatus,
  ClubPaginatedApiSuccessEnvelope,
  ClubUploadPurpose,
  CreateClubRequest,
  CreateClubResult,
  DeactivateClubResult,
  DiscoverClubsParams,
  DiscoverClubsResult,
  ManagerApplication,
  ManagerApplicationProofUrlResult,
  OwnActiveMembership,
  OwnClubJoinRequest,
  OwnManagerApplicationsResult,
  OwnMembershipHistoryItem,
  PresignClubUploadRequest,
  ReceivedClubInvitation,
  SentClubInvitation,
  StagedUploadReference,
  SubmitManagerApplicationRequest,
  UpdateClubRequest,
} from '../types/club.types';
import type { PresignUploadResult } from '../types/profile.types';
import { ApiServiceError, apiClient, normalizeApiError } from './api';

const S3_UPLOAD_TIMEOUT_MS = 60_000;

function normalizeClubS3Error(error: unknown): ApiServiceError {
  if (error instanceof ApiServiceError) {
    return error;
  }
  if (axios.isCancel(error)) {
    return new ApiServiceError({
      statusCode: null,
      code: 'UPLOAD_CANCELLED',
      message: 'File upload was cancelled.',
      isNetworkError: false,
    });
  }
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return new ApiServiceError({
        statusCode: null,
        code: 'NETWORK_ERROR',
        message:
          'Unable to upload file to storage. Check your connection and try again.',
        isNetworkError: true,
      });
    }
    const status = error.response.status;
    if (status === 403) {
      return new ApiServiceError({
        statusCode: status,
        code: 'S3_UPLOAD_FORBIDDEN',
        message:
          'Upload permission expired or was rejected by storage. Please retry.',
        isNetworkError: false,
      });
    }
    if (status >= 400 && status < 500) {
      return new ApiServiceError({
        statusCode: status,
        code: 'S3_UPLOAD_REJECTED',
        message:
          'Selected file did not meet storage upload policy constraints.',
        isNetworkError: false,
      });
    }
    return new ApiServiceError({
      statusCode: status,
      code: 'S3_UPLOAD_FAILED',
      message: 'Object storage failed to receive the upload. Please retry.',
      isNetworkError: false,
    });
  }
  return normalizeApiError(error);
}

export const clubService = {
  async createPresignedUpload(
    payload: PresignClubUploadRequest,
  ): Promise<PresignUploadResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<PresignUploadResult>
      >('/uploads/presign', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async uploadFileToStagedS3(params: {
    purpose: ClubUploadPurpose;
    file: File;
    clubId?: string;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }): Promise<StagedUploadReference> {
    const presign = await clubService.createPresignedUpload({
      purpose: params.purpose,
      contentType: params.file.type,
      fileSize: params.file.size,
      ...(params.clubId ? { clubId: params.clubId } : {}),
    });

    const formData = new FormData();
    for (const [key, value] of Object.entries(presign.fields)) {
      formData.append(key, value);
    }
    formData.append('file', params.file);

    try {
      await axios.post(presign.uploadUrl, formData, {
        withCredentials: false,
        timeout: S3_UPLOAD_TIMEOUT_MS,
        signal: params.signal,
        onUploadProgress: (event) => {
          if (params.onProgress && event.total && event.total > 0) {
            params.onProgress(
              Math.min(100, Math.round((event.loaded * 100) / event.total)),
            );
          }
        },
      });
    } catch (error: unknown) {
      throw normalizeClubS3Error(error);
    }

    return {
      objectKey: presign.objectKey,
      uploadToken: presign.uploadToken,
    };
  },

  async submitManagerApplication(
    payload: SubmitManagerApplicationRequest,
  ): Promise<ManagerApplication> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ManagerApplication>
      >('/manager-applications', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getMyManagerApplications(): Promise<OwnManagerApplicationsResult> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<OwnManagerApplicationsResult>
      >('/manager-applications/me');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getManagerApplicationProofUrl(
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

  async createClub(payload: CreateClubRequest): Promise<CreateClubResult> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<CreateClubResult>>(
        '/clubs',
        payload,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async discoverClubs(params: DiscoverClubsParams): Promise<DiscoverClubsResult> {
    try {
      const query: Record<string, string | number> = {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        sortBy: params.sortBy ?? 'createdAt',
        sortOrder: params.sortOrder ?? 'desc',
      };
      if (params.q?.trim()) {
        query.q = params.q.trim();
      }
      if (params.district) {
        query.district = params.district;
      }
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<DiscoverClubsResult['items']>
      >('/clubs', { params: query });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getClubDetail(clubId: string): Promise<ClubDetail> {
    try {
      const response = await apiClient.get<ApiSuccessEnvelope<ClubDetail>>(
        `/clubs/${encodeURIComponent(clubId)}`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async updateClub(
    clubId: string,
    payload: UpdateClubRequest,
  ): Promise<ClubDetail> {
    try {
      const response = await apiClient.patch<ApiSuccessEnvelope<ClubDetail>>(
        `/clubs/${encodeURIComponent(clubId)}`,
        payload,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async deactivateClub(clubId: string): Promise<DeactivateClubResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<DeactivateClubResult>
      >(`/clubs/${encodeURIComponent(clubId)}/deactivate`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async inviteUser(clubId: string, username: string): Promise<ClubInvitation> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubInvitation>>(
        `/clubs/${encodeURIComponent(clubId)}/invitations`,
        { username },
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listReceivedInvitations(params: {
    status?: ClubInvitationStatus;
    page?: number;
    limit?: number;
  }): Promise<{
    items: ReceivedClubInvitation[];
    pagination: ClubPaginatedApiSuccessEnvelope<ReceivedClubInvitation[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<ReceivedClubInvitation[]>
      >('/club-invitations/received', { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listSentInvitations(
    clubId: string,
    params: {
      status?: ClubInvitationStatus;
      page?: number;
      limit?: number;
    },
  ): Promise<{
    items: SentClubInvitation[];
    pagination: ClubPaginatedApiSuccessEnvelope<SentClubInvitation[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<SentClubInvitation[]>
      >(`/clubs/${encodeURIComponent(clubId)}/invitations`, { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async acceptInvitation(
    invitationId: string,
  ): Promise<AcceptClubInvitationResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AcceptClubInvitationResult>
      >(`/club-invitations/${encodeURIComponent(invitationId)}/accept`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async declineInvitation(invitationId: string): Promise<ClubInvitation> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubInvitation>>(
        `/club-invitations/${encodeURIComponent(invitationId)}/decline`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async cancelInvitation(invitationId: string): Promise<ClubInvitation> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubInvitation>>(
        `/club-invitations/${encodeURIComponent(invitationId)}/cancel`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async submitJoinRequest(clubId: string): Promise<ClubJoinRequest> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubJoinRequest>>(
        `/clubs/${encodeURIComponent(clubId)}/join-requests`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listOwnJoinRequests(params: {
    status?: ClubJoinRequestStatus;
    page?: number;
    limit?: number;
  }): Promise<{
    items: OwnClubJoinRequest[];
    pagination: ClubPaginatedApiSuccessEnvelope<OwnClubJoinRequest[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<OwnClubJoinRequest[]>
      >('/club-join-requests/me', { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async cancelJoinRequest(requestId: string): Promise<ClubJoinRequest> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubJoinRequest>>(
        `/club-join-requests/${encodeURIComponent(requestId)}/cancel`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listClubJoinRequests(
    clubId: string,
    params: {
      status?: ClubJoinRequestStatus;
      page?: number;
      limit?: number;
    },
  ): Promise<{
    items: ClubJoinRequestQueueItem[];
    pagination: ClubPaginatedApiSuccessEnvelope<ClubJoinRequestQueueItem[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<ClubJoinRequestQueueItem[]>
      >(`/clubs/${encodeURIComponent(clubId)}/join-requests`, { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async approveJoinRequest(
    clubId: string,
    requestId: string,
  ): Promise<ApproveClubJoinRequestResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ApproveClubJoinRequestResult>
      >(
        `/clubs/${encodeURIComponent(clubId)}/join-requests/${encodeURIComponent(requestId)}/approve`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async rejectJoinRequest(
    clubId: string,
    requestId: string,
  ): Promise<ClubJoinRequest> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubJoinRequest>>(
        `/clubs/${encodeURIComponent(clubId)}/join-requests/${encodeURIComponent(requestId)}/reject`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listActiveClubMembers(
    clubId: string,
    params: {
      role?: 'MANAGER' | 'PLAYER';
      page?: number;
      limit?: number;
    },
  ): Promise<{
    items: ClubActiveMember[];
    pagination: ClubPaginatedApiSuccessEnvelope<ClubActiveMember[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<ClubActiveMember[]>
      >(`/clubs/${encodeURIComponent(clubId)}/members`, { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getMyActiveMembership(): Promise<OwnActiveMembership | null> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<OwnActiveMembership | null>
      >('/club-memberships/me');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listOwnMembershipHistory(params: {
    page?: number;
    limit?: number;
  }): Promise<{
    items: OwnMembershipHistoryItem[];
    pagination: ClubPaginatedApiSuccessEnvelope<OwnMembershipHistoryItem[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<OwnMembershipHistoryItem[]>
      >('/club-memberships/me/history', { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async listClubMembershipHistory(
    clubId: string,
    params: {
      status?: ClubMembershipStatus;
      page?: number;
      limit?: number;
    },
  ): Promise<{
    items: ClubMembershipHistoryItem[];
    pagination: ClubPaginatedApiSuccessEnvelope<ClubMembershipHistoryItem[]>['pagination'];
  }> {
    try {
      const response = await apiClient.get<
        ClubPaginatedApiSuccessEnvelope<ClubMembershipHistoryItem[]>
      >(`/clubs/${encodeURIComponent(clubId)}/members/history`, { params });
      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async leaveClub(clubId: string): Promise<ClubMembership> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<ClubMembership>>(
        `/clubs/${encodeURIComponent(clubId)}/leave`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async removeClubMember(
    clubId: string,
    userId: string,
    removalReason?: string,
  ): Promise<ClubMembership> {
    try {
      const body = removalReason?.trim()
        ? { removalReason: removalReason.trim() }
        : {};
      const response = await apiClient.post<ApiSuccessEnvelope<ClubMembership>>(
        `/clubs/${encodeURIComponent(clubId)}/members/${encodeURIComponent(userId)}/remove`,
        body,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async initiateManagerTransfer(
    clubId: string,
    newManagerId: string,
  ): Promise<ClubManagerTransfer> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ClubManagerTransfer>
      >(`/clubs/${encodeURIComponent(clubId)}/manager-transfers`, {
        newManagerId,
      });
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getCurrentManagerTransfer(
    clubId: string,
  ): Promise<ClubManagerTransferDetail> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<ClubManagerTransferDetail>
      >(`/clubs/${encodeURIComponent(clubId)}/manager-transfers/current`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async acceptManagerTransfer(
    clubId: string,
    transferId: string,
  ): Promise<AcceptClubManagerTransferResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AcceptClubManagerTransferResult>
      >(
        `/clubs/${encodeURIComponent(clubId)}/manager-transfers/${encodeURIComponent(transferId)}/accept`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async rejectManagerTransfer(
    clubId: string,
    transferId: string,
  ): Promise<ClubManagerTransfer> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ClubManagerTransfer>
      >(
        `/clubs/${encodeURIComponent(clubId)}/manager-transfers/${encodeURIComponent(transferId)}/reject`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async cancelManagerTransfer(
    clubId: string,
    transferId: string,
  ): Promise<ClubManagerTransfer> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<ClubManagerTransfer>
      >(
        `/clubs/${encodeURIComponent(clubId)}/manager-transfers/${encodeURIComponent(transferId)}/cancel`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },
};
