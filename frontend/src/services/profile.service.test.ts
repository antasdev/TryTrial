import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OwnUserProfile,
  PresignUploadResult,
  UpdateOwnProfileImageResult,
} from '../types/profile.types';
import { ApiServiceError, apiClient } from './api';
import { profileService } from './profile.service';

const sampleProfile: OwnUserProfile = {
  id: 'profile-uuid-1',
  userName: 'rahul_kerala',
  displayName: 'Rahul Menon',
  phoneNo: '+91 98765 43210',
  dateOfBirth: '2002-05-14',
  profileImage: 'https://cdn.example.com/public/users/u1/avatar.webp',
  bio: 'Midfielder based in Ernakulam',
  location: 'Kochi, Kerala',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T06:30:00.000Z',
};

const envelopeMeta = {
  requestId: 'req-123',
  timestamp: '2026-12-28T06:31:00.000Z',
};

describe('profileService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches and updates own profile via authenticated apiClient', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, data: sampleProfile, meta: envelopeMeta },
    });
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      data: {
        success: true,
        data: { ...sampleProfile, bio: null },
        meta: envelopeMeta,
      },
    });

    await expect(profileService.getOwnProfile()).resolves.toEqual(
      sampleProfile,
    );
    expect(getSpy).toHaveBeenCalledWith('/users/me/profile');

    await expect(
      profileService.updateOwnProfile({ bio: null }),
    ).resolves.toEqual({ ...sampleProfile, bio: null });
    expect(patchSpy).toHaveBeenCalledWith('/users/me/profile', { bio: null });
  });

  it('normalizes backend validation and conflict errors via ApiServiceError', async () => {
    const axiosConflict = new AxiosError(
      'Conflict',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: 'USERNAME_TAKEN',
            message: 'This username is already taken.',
          },
          meta: envelopeMeta,
        },
      },
    );

    vi.spyOn(apiClient, 'patch').mockRejectedValueOnce(axiosConflict);

    await expect(
      profileService.updateOwnProfile({ userName: 'taken_user' }),
    ).rejects.toMatchObject({
      name: 'ApiServiceError',
      statusCode: 409,
      code: 'USERNAME_TAKEN',
      message: 'This username is already taken.',
    });
  });

  it('requests presign and confirms profile image with exact contracts', async () => {
    const presignResult: PresignUploadResult = {
      uploadMethod: 'POST',
      uploadUrl: 'https://trytrial-dev-private.s3.us-east-1.amazonaws.com',
      fields: {
        key: 'staging/users/u1/obj-1.webp',
        'Content-Type': 'image/webp',
        'x-amz-meta-owner-id': 'u1',
        'x-amz-meta-purpose': 'USER_PROFILE_IMAGE',
        Policy: 'base64-policy',
        'X-Amz-Signature': 'sig',
      },
      objectKey: 'staging/users/u1/obj-1.webp',
      uploadToken: 'signed-upload-token',
      expiresInSeconds: 300,
    };

    const confirmResult: UpdateOwnProfileImageResult = {
      profileImageKey: 'public/users/u1/final.webp',
      profileImageUrl:
        'https://trytrial-dev-public.s3.us-east-1.amazonaws.com/public/users/u1/final.webp',
    };

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: presignResult, meta: envelopeMeta },
    });
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      data: { success: true, data: confirmResult, meta: envelopeMeta },
    });

    await expect(
      profileService.createProfileImagePresign({
        purpose: 'USER_PROFILE_IMAGE',
        contentType: 'image/webp',
        fileSize: 1024,
      }),
    ).resolves.toEqual(presignResult);
    expect(postSpy).toHaveBeenCalledWith('/uploads/presign', {
      purpose: 'USER_PROFILE_IMAGE',
      contentType: 'image/webp',
      fileSize: 1024,
    });

    await expect(
      profileService.confirmProfileImage({
        objectKey: presignResult.objectKey,
        uploadToken: presignResult.uploadToken,
      }),
    ).resolves.toEqual(confirmResult);
    expect(patchSpy).toHaveBeenCalledWith('/users/me/profile/image', {
      objectKey: presignResult.objectKey,
      uploadToken: presignResult.uploadToken,
    });
  });

  it('uploads directly to S3 via standalone axios without auth/cookies, appends fields before file, and reports progress', async () => {
    const presign: PresignUploadResult = {
      uploadMethod: 'POST',
      uploadUrl: 'https://trytrial-dev-private.s3.us-east-1.amazonaws.com',
      fields: {
        key: 'staging/users/u1/obj-1.png',
        'Content-Type': 'image/png',
        'x-amz-meta-owner-id': 'u1',
        Policy: 'policy-value',
      },
      objectKey: 'staging/users/u1/obj-1.png',
      uploadToken: 'tok-1',
      expiresInSeconds: 300,
    };

    const file = new File([new Uint8Array([1, 2, 3, 4])], 'avatar.png', {
      type: 'image/png',
    });

    const apiPostSpy = vi.spyOn(apiClient, 'post');
    const standalonePostSpy = vi
      .spyOn(axios, 'post')
      .mockImplementation(async (_url, _body, config) => {
        config?.onUploadProgress?.({
          loaded: 2,
          total: 4,
          bytes: 2,
          lengthComputable: true,
        });
        config?.onUploadProgress?.({
          loaded: 4,
          total: 4,
          bytes: 2,
          lengthComputable: true,
        });
        return { status: 204, data: '' };
      });

    const progressEvents: number[] = [];
    await profileService.uploadFileToPresignedPost(presign, file, {
      onProgress: (pct) => progressEvents.push(pct),
    });

    expect(apiPostSpy).not.toHaveBeenCalled();
    expect(standalonePostSpy).toHaveBeenCalledTimes(1);

    const [calledUrl, calledBody, calledConfig] =
      standalonePostSpy.mock.calls[0] ?? [];
    expect(calledUrl).toBe(presign.uploadUrl);
    expect(calledBody).toBeInstanceOf(FormData);
    expect(calledConfig?.withCredentials).toBe(false);
    expect(calledConfig?.timeout).toBe(60_000);
    expect(calledConfig?.headers).toBeUndefined();

    const entries = Array.from((calledBody as FormData).entries());
    const keys = entries.map(([k]) => k);
    expect(keys).toEqual([
      'key',
      'Content-Type',
      'x-amz-meta-owner-id',
      'Policy',
      'file',
    ]);
    expect(entries[0]).toEqual(['key', 'staging/users/u1/obj-1.png']);
    expect(entries[4]?.[0]).toBe('file');
    expect(entries[4]?.[1]).toBe(file);
    expect(progressEvents).toEqual([50, 100]);
  });

  it('normalizes S3 403/400 and network failures into ApiServiceError', async () => {
    const presign: PresignUploadResult = {
      uploadMethod: 'POST',
      uploadUrl: 'https://trytrial-dev-private.s3.us-east-1.amazonaws.com',
      fields: { key: 'staging/users/u1/obj-1.png' },
      objectKey: 'staging/users/u1/obj-1.png',
      uploadToken: 'tok-1',
      expiresInSeconds: 300,
    };
    const file = new File([new Uint8Array([1, 2])], 'avatar.png', {
      type: 'image/png',
    });

    vi.spyOn(axios, 'post')
      .mockRejectedValueOnce(
        new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, {
          status: 403,
          statusText: 'Forbidden',
          headers: {},
          config: { headers: new AxiosHeaders() },
          data: '<Error><Code>AccessDenied</Code></Error>',
        }),
      )
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));

    await expect(
      profileService.uploadFileToPresignedPost(presign, file),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'S3_UPLOAD_FORBIDDEN',
    });

    await expect(
      profileService.uploadFileToPresignedPost(presign, file),
    ).rejects.toBeInstanceOf(ApiServiceError);
  });

  it('calls account deactivation, erasure request, erasure status, and cancellation endpoints with exact contracts', async () => {
    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { status: 'INACTIVE' },
          meta: envelopeMeta,
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            status: 'INACTIVE',
            erasureStatus: 'PENDING',
            erasureRequestedAt: '2026-12-29T10:00:00.000Z',
            erasureScheduledAt: '2027-01-28T10:00:00.000Z',
            erasureActionToken: 'tok-abc',
          },
          meta: envelopeMeta,
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            erasureStatus: 'PENDING',
            erasureRequestedAt: '2026-12-29T10:00:00.000Z',
            erasureScheduledAt: '2027-01-28T10:00:00.000Z',
            erasureCancelledAt: null,
            erasureCompletedAt: null,
          },
          meta: envelopeMeta,
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            erasureStatus: 'CANCELLED',
            erasureCancelledAt: '2026-12-29T10:15:00.000Z',
            accountStatus: 'ACTIVE',
          },
          meta: envelopeMeta,
        },
      });

    await expect(profileService.deactivateOwnAccount()).resolves.toEqual({
      status: 'INACTIVE',
    });
    expect(postSpy).toHaveBeenNthCalledWith(1, '/users/me/deactivate');

    await expect(profileService.requestAccountErasure()).resolves.toMatchObject({
      status: 'INACTIVE',
      erasureStatus: 'PENDING',
      erasureActionToken: 'tok-abc',
    });
    expect(postSpy).toHaveBeenNthCalledWith(2, '/users/me/erasure-request');

    await expect(
      profileService.getAccountErasureStatus({ erasureActionToken: 'tok-abc' }),
    ).resolves.toMatchObject({ erasureStatus: 'PENDING' });
    expect(postSpy).toHaveBeenNthCalledWith(
      3,
      '/users/me/erasure-request/status',
      { erasureActionToken: 'tok-abc' },
    );

    await expect(
      profileService.cancelAccountErasure({ erasureActionToken: 'tok-abc' }),
    ).resolves.toMatchObject({
      erasureStatus: 'CANCELLED',
      accountStatus: 'ACTIVE',
    });
    expect(postSpy).toHaveBeenNthCalledWith(
      4,
      '/users/me/erasure-request/cancel',
      { erasureActionToken: 'tok-abc' },
    );
  });
});
