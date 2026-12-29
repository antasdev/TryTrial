import { useCallback, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiServiceError } from '../services/api';
import { profileService } from '../services/profile.service';
import { useAuthStore } from '../store/auth.store';
import type { ApiValidationIssue } from '../types/auth.types';
import {
  UPLOAD_PURPOSE,
  type OwnUserProfile,
  type ProfileFormValues,
  type ProfileImageMimeType,
  type UpdateOwnProfileImageResult,
  type UpdateOwnProfileRequest,
} from '../types/profile.types';

export const profileKeys = {
  all: ['profile'] as const,
  own: () => [...profileKeys.all, 'me'] as const,
};

export type EditableProfileField = keyof ProfileFormValues;

export type ProfileUpdateFieldErrors = Partial<
  Record<EditableProfileField, string>
>;

export type ProfileUpdateOutcome =
  | { ok: true; profile: OwnUserProfile }
  | {
      ok: false;
      bannerError: string | null;
      fieldErrors: ProfileUpdateFieldErrors;
    };

const EDITABLE_PROFILE_FIELDS = new Set<EditableProfileField>([
  'userName',
  'displayName',
  'phoneNo',
  'dateOfBirth',
  'bio',
  'location',
  'showOnlineStatus',
]);

function extractValidationDetails(details: unknown): ApiValidationIssue[] {
  if (!Array.isArray(details)) return [];
  return details.filter(
    (item): item is ApiValidationIssue =>
      typeof item === 'object' &&
      item !== null &&
      'field' in item &&
      'message' in item &&
      typeof item.field === 'string' &&
      typeof item.message === 'string',
  );
}

function isEditableProfileField(field: string): field is EditableProfileField {
  return EDITABLE_PROFILE_FIELDS.has(field as EditableProfileField);
}

export function mapUpdateProfileError(error: unknown): {
  bannerError: string | null;
  fieldErrors: ProfileUpdateFieldErrors;
} {
  if (!(error instanceof ApiServiceError)) {
    return {
      bannerError: 'Unable to save your profile right now. Please try again.',
      fieldErrors: {},
    };
  }

  const fieldErrors: ProfileUpdateFieldErrors = {};

  if (error.code === 'USERNAME_TAKEN') {
    fieldErrors.userName =
      error.message || 'This username is already taken.';
    return { bannerError: null, fieldErrors };
  }

  if (error.code === 'VALIDATION_ERROR' || error.statusCode === 400) {
    const issues = extractValidationDetails(error.details);
    let mappedCount = 0;
    for (const issue of issues) {
      if (isEditableProfileField(issue.field)) {
        fieldErrors[issue.field] = issue.message;
        mappedCount += 1;
      }
    }

    if (mappedCount > 0) {
      return { bannerError: null, fieldErrors };
    }

    return {
      bannerError:
        issues[0]?.message ??
        error.message ??
        'Please review your profile details and retry.',
      fieldErrors,
    };
  }

  if (
    error.statusCode === 403 ||
    error.code.startsWith('ACCOUNT_')
  ) {
    return {
      bannerError:
        error.message ||
        'Your account status does not allow profile modifications right now.',
      fieldErrors,
    };
  }

  if (error.statusCode === 404 || error.code === 'PROFILE_NOT_FOUND') {
    return {
      bannerError:
        error.message ||
        'Your profile record could not be found for this account.',
      fieldErrors,
    };
  }

  if (error.isNetworkError || (error.statusCode !== null && error.statusCode >= 500)) {
    return {
      bannerError:
        error.message ||
        'A connection or server issue occurred while saving. Your changes are still here—please try again.',
      fieldErrors,
    };
  }

  return {
    bannerError:
      error.message || 'Unable to save your profile right now. Please try again.',
    fieldErrors,
  };
}

export interface UseOwnProfileResult {
  profile: OwnUserProfile | null;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  isProfileNotFound: boolean;
  error: ApiServiceError | Error | null;
  refetch: () => Promise<unknown>;
}

export function useOwnProfile(): UseOwnProfileResult {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const query = useQuery<OwnUserProfile, ApiServiceError | Error>({
    queryKey: profileKeys.own(),
    queryFn: () => profileService.getOwnProfile(),
    enabled: isAuthenticated,
  });

  const isProfileNotFound =
    query.error instanceof ApiServiceError &&
    query.error.code === 'PROFILE_NOT_FOUND';

  return {
    profile: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    isProfileNotFound,
    error: query.error ?? null,
    refetch: () => query.refetch(),
  };
}

export interface UseUpdateOwnProfileResult {
  saveProfile: (
    payload: UpdateOwnProfileRequest,
  ) => Promise<ProfileUpdateOutcome | null>;
  isPending: boolean;
  error: ApiServiceError | Error | null;
  reset: () => void;
}

export function useUpdateOwnProfile(): UseUpdateOwnProfileResult {
  const queryClient = useQueryClient();
  const syncCurrentUserSummary = useAuthStore(
    (state) => state.syncCurrentUserSummary,
  );
  const inFlightRef = useRef(false);

  const mutation = useMutation<
    OwnUserProfile,
    ApiServiceError | Error,
    UpdateOwnProfileRequest
  >({
    mutationFn: (payload) => profileService.updateOwnProfile(payload),
    onSuccess: (updatedProfile) => {
      queryClient.setQueryData<OwnUserProfile>(
        profileKeys.own(),
        updatedProfile,
      );
      syncCurrentUserSummary(updatedProfile);
    },
  });

  const { mutateAsync, isPending, error, reset } = mutation;

  const saveProfile = useCallback(
    async (
      payload: UpdateOwnProfileRequest,
    ): Promise<ProfileUpdateOutcome | null> => {
      if (inFlightRef.current) {
        return null;
      }

      inFlightRef.current = true;
      try {
        const updatedProfile = await mutateAsync(payload);
        return { ok: true, profile: updatedProfile };
      } catch (err: unknown) {
        const mapped = mapUpdateProfileError(err);
        return {
          ok: false,
          bannerError: mapped.bannerError,
          fieldErrors: mapped.fieldErrors,
        };
      } finally {
        inFlightRef.current = false;
      }
    },
    [mutateAsync],
  );

  return {
    saveProfile,
    isPending,
    error: error ?? null,
    reset,
  };
}

export type ProfileImageUploadStage =
  | 'idle'
  | 'presigning'
  | 'uploading'
  | 'confirming';

export type ProfileImageUploadOutcome =
  | { ok: true; result: UpdateOwnProfileImageResult }
  | { ok: false; cancelled: boolean; errorMessage: string };

type ActiveUploadStage = Exclude<ProfileImageUploadStage, 'idle'>;

function createCancelledUploadError(): ApiServiceError {
  return new ApiServiceError({
    statusCode: null,
    code: 'UPLOAD_CANCELLED',
    message: 'Photo upload was cancelled.',
    isNetworkError: false,
  });
}

export function mapProfileImageUploadError(
  error: unknown,
  stage: ActiveUploadStage,
): { cancelled: boolean; errorMessage: string } {
  if (error instanceof ApiServiceError) {
    if (error.code === 'UPLOAD_CANCELLED') {
      return {
        cancelled: true,
        errorMessage: 'Photo upload was cancelled.',
      };
    }

    if (error.statusCode === 401 || error.code === 'UNAUTHORIZED') {
      return {
        cancelled: false,
        errorMessage: 'Your session has expired. Please sign in again.',
      };
    }

    if (error.code.startsWith('ACCOUNT_')) {
      return {
        cancelled: false,
        errorMessage:
          error.message ||
          'Your account status does not allow photo updates right now.',
      };
    }

    if (error.statusCode === 404 || error.code === 'PROFILE_NOT_FOUND') {
      return {
        cancelled: false,
        errorMessage:
          error.message || 'Your user profile record could not be found.',
      };
    }

    if (stage === 'confirming') {
      if (error.code === 'FILE_VALIDATION_FAILED') {
        return {
          cancelled: false,
          errorMessage: `${error.message} Please select your image and try uploading again.`,
        };
      }

      if (error.statusCode === 403 || error.code === 'FORBIDDEN') {
        return {
          cancelled: false,
          errorMessage:
            'Upload confirmation expired or was unauthorized. Please upload your photo again to start a fresh upload.',
        };
      }

      return {
        cancelled: false,
        errorMessage:
          'Your photo uploaded to storage, but profile confirmation failed. Your previous photo was kept—please retry to start a fresh upload.',
      };
    }

    if (stage === 'uploading') {
      return {
        cancelled: false,
        errorMessage:
          error.message ||
          'Image upload to storage failed. Please check your connection and try again.',
      };
    }

    if (error.statusCode === 429 || error.code === 'RATE_LIMIT_EXCEEDED') {
      return {
        cancelled: false,
        errorMessage:
          'Too many upload attempts. Please wait a moment before trying again.',
      };
    }

    if (
      error.code === 'STORAGE_UNAVAILABLE' ||
      error.statusCode === 503 ||
      (error.statusCode !== null && error.statusCode >= 500) ||
      error.isNetworkError
    ) {
      return {
        cancelled: false,
        errorMessage:
          error.message ||
          'Unable to prepare photo upload right now. Please try again.',
      };
    }

    return {
      cancelled: false,
      errorMessage:
        error.message || 'Unable to upload photo right now. Please try again.',
    };
  }

  if (stage === 'confirming') {
    return {
      cancelled: false,
      errorMessage:
        'Image confirmation failed before your profile was updated. Your previous photo was kept—please retry to start a fresh upload.',
    };
  }

  return {
    cancelled: false,
    errorMessage: 'Unable to upload photo right now. Please try again.',
  };
}

export interface UseUpdateOwnProfileImageResult {
  uploadProfileImage: (
    file: File,
    contentType: ProfileImageMimeType,
  ) => Promise<ProfileImageUploadOutcome | null>;
  cancelUpload: () => void;
  isPending: boolean;
  stage: ProfileImageUploadStage;
  progress: number;
  reset: () => void;
}

export function useUpdateOwnProfileImage(): UseUpdateOwnProfileImageResult {
  const queryClient = useQueryClient();
  const syncCurrentUserSummary = useAuthStore(
    (state) => state.syncCurrentUserSummary,
  );

  const [stage, setStage] = useState<ProfileImageUploadStage>('idle');
  const [progress, setProgress] = useState(0);

  const inFlightRef = useRef(false);
  const activeStageRef = useRef<ActiveUploadStage>('presigning');
  const abortControllerRef = useRef<AbortController | null>(null);

  const mutation = useMutation<
    UpdateOwnProfileImageResult,
    ApiServiceError | Error,
    { file: File; contentType: ProfileImageMimeType; signal: AbortSignal }
  >({
    mutationFn: async ({ file, contentType, signal }) => {
      activeStageRef.current = 'presigning';
      setStage('presigning');
      setProgress(0);

      const presign = await profileService.createProfileImagePresign({
        purpose: UPLOAD_PURPOSE.USER_PROFILE_IMAGE,
        contentType,
        fileSize: file.size,
      });

      if (signal.aborted) {
        throw createCancelledUploadError();
      }

      activeStageRef.current = 'uploading';
      setStage('uploading');

      await profileService.uploadFileToPresignedPost(presign, file, {
        signal,
        onProgress: (pct) => setProgress(pct),
      });

      if (signal.aborted) {
        throw createCancelledUploadError();
      }

      activeStageRef.current = 'confirming';
      setStage('confirming');
      setProgress(100);

      return profileService.confirmProfileImage({
        objectKey: presign.objectKey,
        uploadToken: presign.uploadToken,
      });
    },
    onSuccess: (confirmResult) => {
      const existingProfile = queryClient.getQueryData<OwnUserProfile>(
        profileKeys.own(),
      );

      if (existingProfile) {
        const updatedProfile: OwnUserProfile = {
          ...existingProfile,
          profileImage: confirmResult.profileImageUrl,
        };
        queryClient.setQueryData<OwnUserProfile>(
          profileKeys.own(),
          updatedProfile,
        );
        syncCurrentUserSummary(updatedProfile);
      } else {
        void queryClient.invalidateQueries({ queryKey: profileKeys.own() });
      }
    },
  });

  const { mutateAsync, isPending, reset: resetMutation } = mutation;

  const uploadProfileImage = useCallback(
    async (
      file: File,
      contentType: ProfileImageMimeType,
    ): Promise<ProfileImageUploadOutcome | null> => {
      if (inFlightRef.current) {
        return null;
      }

      inFlightRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await mutateAsync({
          file,
          contentType,
          signal: controller.signal,
        });
        return { ok: true, result };
      } catch (err: unknown) {
        const mapped = mapProfileImageUploadError(err, activeStageRef.current);
        return {
          ok: false,
          cancelled: mapped.cancelled,
          errorMessage: mapped.errorMessage,
        };
      } finally {
        abortControllerRef.current = null;
        inFlightRef.current = false;
        setStage('idle');
        setProgress(0);
      }
    },
    [mutateAsync],
  );

  const cancelUpload = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    resetMutation();
    setStage('idle');
    setProgress(0);
  }, [resetMutation]);

  return {
    uploadProfileImage,
    cancelUpload,
    isPending,
    stage,
    progress,
    reset,
  };
}
