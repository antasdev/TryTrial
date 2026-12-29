import axios from 'axios';
import type { ApiSuccessEnvelope } from '../types/auth.types';
import type {
  AccountErasureStatusResult,
  CancelAccountErasureResult,
  DeactivateOwnAccountResult,
  ErasureActionTokenRequest,
  OwnUserProfile,
  PresignUploadRequest,
  PresignUploadResult,
  RequestAccountErasureResult,
  UpdateOwnProfileImageRequest,
  UpdateOwnProfileImageResult,
  UpdateOwnProfileRequest,
} from '../types/profile.types';
import { ApiServiceError, apiClient, normalizeApiError } from './api';

const S3_UPLOAD_TIMEOUT_MS = 60_000;

export interface PresignedUploadOptions {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

function normalizeS3UploadError(error: unknown): ApiServiceError {
  if (error instanceof ApiServiceError) {
    return error;
  }

  if (axios.isCancel(error)) {
    return new ApiServiceError({
      statusCode: null,
      code: 'UPLOAD_CANCELLED',
      message: 'Photo upload was cancelled.',
      isNetworkError: false,
    });
  }

  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return new ApiServiceError({
        statusCode: null,
        code: 'NETWORK_ERROR',
        message:
          'Unable to upload image to storage. Check your connection and try again.',
        isNetworkError: true,
      });
    }

    const status = error.response.status;
    if (status === 403) {
      return new ApiServiceError({
        statusCode: status,
        code: 'S3_UPLOAD_FORBIDDEN',
        message:
          'Upload permission expired or was rejected by storage. Please request a fresh upload and retry.',
        isNetworkError: false,
      });
    }

    if (status >= 400 && status < 500) {
      return new ApiServiceError({
        statusCode: status,
        code: 'S3_UPLOAD_REJECTED',
        message:
          'Selected image did not meet storage upload policy constraints (format or size <= 5 MB).',
        isNetworkError: false,
      });
    }

    return new ApiServiceError({
      statusCode: status,
      code: 'S3_UPLOAD_FAILED',
      message:
        'Object storage service failed to receive the upload. Please try again shortly.',
      isNetworkError: false,
    });
  }

  return normalizeApiError(error);
}

export const profileService = {
  async getOwnProfile(): Promise<OwnUserProfile> {
    try {
      const response = await apiClient.get<ApiSuccessEnvelope<OwnUserProfile>>(
        '/users/me/profile',
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async updateOwnProfile(
    payload: UpdateOwnProfileRequest,
  ): Promise<OwnUserProfile> {
    try {
      const response = await apiClient.patch<
        ApiSuccessEnvelope<OwnUserProfile>
      >('/users/me/profile', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async createProfileImagePresign(
    payload: PresignUploadRequest,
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

  /**
   * Uploads the selected file directly to AWS S3 using standalone Axios
   * without backend auth headers, cookies, or manual multipart Content-Type.
   * Appends all presigned policy fields strictly before `file`.
   */
  async uploadFileToPresignedPost(
    presign: PresignUploadResult,
    file: File,
    options?: PresignedUploadOptions,
  ): Promise<void> {
    const formData = new FormData();
    for (const [key, value] of Object.entries(presign.fields)) {
      formData.append(key, value);
    }
    formData.append('file', file);

    try {
      await axios.post(presign.uploadUrl, formData, {
        withCredentials: false,
        timeout: S3_UPLOAD_TIMEOUT_MS,
        signal: options?.signal,
        onUploadProgress: (progressEvent) => {
          if (!options?.onProgress) return;
          if (progressEvent.total && progressEvent.total > 0) {
            const pct = Math.min(
              100,
              Math.max(
                0,
                Math.round((progressEvent.loaded / progressEvent.total) * 100),
              ),
            );
            options.onProgress(pct);
          } else if (typeof progressEvent.progress === 'number') {
            options.onProgress(
              Math.min(100, Math.max(0, Math.round(progressEvent.progress * 100))),
            );
          }
        },
      });
    } catch (error: unknown) {
      throw normalizeS3UploadError(error);
    }
  },

  async confirmProfileImage(
    payload: UpdateOwnProfileImageRequest,
  ): Promise<UpdateOwnProfileImageResult> {
    try {
      const response = await apiClient.patch<
        ApiSuccessEnvelope<UpdateOwnProfileImageResult>
      >('/users/me/profile/image', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async deactivateOwnAccount(): Promise<DeactivateOwnAccountResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<DeactivateOwnAccountResult>
      >('/users/me/deactivate');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async requestAccountErasure(): Promise<RequestAccountErasureResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<RequestAccountErasureResult>
      >('/users/me/erasure-request');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getAccountErasureStatus(
    payload: ErasureActionTokenRequest,
  ): Promise<AccountErasureStatusResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<AccountErasureStatusResult>
      >('/users/me/erasure-request/status', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async cancelAccountErasure(
    payload: ErasureActionTokenRequest,
  ): Promise<CancelAccountErasureResult> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<CancelAccountErasureResult>
      >('/users/me/erasure-request/cancel', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },
};
