import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { profileKeys } from './hooks/useOwnProfile';
import { createQueryClient } from './lib/queryClient';
import { ProfilePage } from './pages/ProfilePage';
import {
  PROFILE_IMAGE_MAX_BYTES,
  validateProfileImageFile,
} from './schemas/profile.schemas';
import { ApiServiceError } from './services/api';
import { authService } from './services/auth.service';
import { profileService } from './services/profile.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import {
  UPLOAD_PURPOSE,
  type OwnUserProfile,
  type PresignUploadResult,
  type UpdateOwnProfileImageResult,
} from './types/profile.types';

const mockUser: AuthSessionUser = {
  id: 'user-123',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  email: 'rahul@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: 'https://cdn.trytrial.in/public/users/u1/current.webp',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  hasPlayerProfile: true,
  activeClubMembership: null,
};

const mockProfile: OwnUserProfile = {
  id: 'user-123',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  phoneNo: '+91 9876543210',
  dateOfBirth: '2002-05-14',
  profileImage: 'https://cdn.trytrial.in/public/users/u1/current.webp',
  bio: 'Centre-forward focused on quick transitions.',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T09:30:00.000Z',
};

const samplePresign: PresignUploadResult = {
  uploadMethod: 'POST',
  uploadUrl: 'https://trytrial-dev-private.s3.us-east-1.amazonaws.com',
  fields: {
    key: 'staging/users/user-123/obj-1.webp',
    'Content-Type': 'image/webp',
    Policy: 'encoded-policy-1',
    'X-Amz-Signature': 'sig-1',
  },
  objectKey: 'staging/users/user-123/obj-1.webp',
  uploadToken: 'upload-token-1',
  expiresInSeconds: 300,
};

const sampleConfirmResult: UpdateOwnProfileImageResult = {
  profileImageKey: 'public/users/user-123/final-2.webp',
  profileImageUrl: 'https://cdn.trytrial.in/public/users/u1/final-2.webp',
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: {
      retry: false,
      gcTime: 0,
    },
    mutations: {
      retry: false,
    },
  });
  return client;
}

function seedAuthenticatedSession(user: AuthSessionUser = mockUser): void {
  useAuthStore.setState({
    accessToken: 'test-access-token',
    currentUser: user,
    isAuthenticated: true,
    isRestoringSession: false,
  });
}

function renderProfilePage(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile']}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function makeFile(name: string, type: string, sizeBytes: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('TryTrial Part 5 - Profile Image Upload & S3 Presigned POST', () => {
  let objectUrlCounter = 0;

  beforeEach(() => {
    vi.restoreAllMocks();
    objectUrlCounter = 0;

    vi.stubGlobal('URL', {
      ...globalThis.URL,
      createObjectURL: vi.fn(() => {
        objectUrlCounter += 1;
        return `blob:mock-preview-${objectUrlCounter}`;
      }),
      revokeObjectURL: vi.fn(),
    });

    useAuthStore.setState({
      accessToken: null,
      currentUser: null,
      isAuthenticated: false,
      isRestoringSession: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('File validation', () => {
    it('accepts JPEG, PNG, WebP, and exact 5 MB boundary, and rejects empty, >5 MB, and unsupported MIME files', () => {
      expect(
        validateProfileImageFile(makeFile('a.jpg', 'image/jpeg', 1024)),
      ).toEqual({
        valid: true,
        contentType: 'image/jpeg',
        fileSize: 1024,
      });

      expect(
        validateProfileImageFile(makeFile('a.png', 'image/png', 2048)),
      ).toEqual({
        valid: true,
        contentType: 'image/png',
        fileSize: 2048,
      });

      expect(
        validateProfileImageFile(
          makeFile('max.webp', 'image/webp', PROFILE_IMAGE_MAX_BYTES),
        ),
      ).toEqual({
        valid: true,
        contentType: 'image/webp',
        fileSize: PROFILE_IMAGE_MAX_BYTES,
      });

      expect(
        validateProfileImageFile(makeFile('empty.png', 'image/png', 0)),
      ).toEqual({
        valid: false,
        error: 'Selected image file cannot be empty.',
      });

      expect(
        validateProfileImageFile(
          makeFile('huge.jpg', 'image/jpeg', PROFILE_IMAGE_MAX_BYTES + 1),
        ),
      ).toEqual({
        valid: false,
        error: 'Profile image must not exceed 5 MB.',
      });

      expect(
        validateProfileImageFile(makeFile('spoofed.jpg', 'image/gif', 1024)),
      ).toEqual({
        valid: false,
        error: 'Supported profile image formats are JPEG, PNG, and WebP.',
      });

      expect(
        validateProfileImageFile(makeFile('no-mime.webp', '', 1024)),
      ).toEqual({
        valid: false,
        error: 'Supported profile image formats are JPEG, PNG, and WebP.',
      });
    });

    it('rejects unsupported file in UI without calling presign API', async () => {
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );
      const presignSpy = vi.spyOn(profileService, 'createProfileImagePresign');

      renderProfilePage(createTestQueryClient());
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const badFile = makeFile('anim.gif', 'image/gif', 1024);

      fireEvent.change(fileInput, { target: { files: [badFile] } });

      expect(
        await screen.findByText(
          'Supported profile image formats are JPEG, PNG, and WebP.',
        ),
      ).toBeInTheDocument();
      expect(presignSpy).not.toHaveBeenCalled();
    });
  });

  describe('Image preview and object URL lifecycle', () => {
    it('shows preview on valid selection, revokes previous URL on replacement and Cancel, and handles broken preview safely', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      const queryClient = createTestQueryClient();
      const { unmount } = renderProfilePage(queryClient);
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);

      // Select first file
      const firstFile = makeFile('first.png', 'image/png', 1500);
      fireEvent.change(fileInput, { target: { files: [firstFile] } });

      const previewImg = await screen.findByRole('img', {
        name: 'Rahul Sharma selected photo preview',
      });
      expect(previewImg).toHaveAttribute('src', 'blob:mock-preview-1');
      // Cache must remain unchanged during preview
      expect(
        queryClient.getQueryData<OwnUserProfile>(profileKeys.own())
          ?.profileImage,
      ).toBe(mockProfile.profileImage);

      // Select second file -> revokes first URL
      const secondFile = makeFile('second.webp', 'image/webp', 2048);
      fireEvent.change(fileInput, { target: { files: [secondFile] } });

      expect(
        await screen.findByRole('img', {
          name: 'Rahul Sharma selected photo preview',
        }),
      ).toHaveAttribute('src', 'blob:mock-preview-2');
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-preview-1');

      // Broken preview falls back gracefully
      fireEvent.error(
        screen.getByRole('img', {
          name: 'Rahul Sharma selected photo preview',
        }),
      );
      expect(
        screen.getByText(/browser preview could not be rendered/i),
      ).toBeInTheDocument();

      // Cancel restores original profile image and revokes second URL
      await user.click(
        screen.getByRole('button', { name: /cancel selection/i }),
      );
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-preview-2');
      expect(
        screen.getByRole('img', { name: 'Rahul Sharma profile photo' }),
      ).toHaveAttribute('src', mockProfile.profileImage);

      // Selecting again and unmounting revokes on unmount
      fireEvent.change(fileInput, { target: { files: [firstFile] } });
      await screen.findByRole('img', {
        name: 'Rahul Sharma selected photo preview',
      });
      unmount();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-preview-3');
    });
  });

  describe('Upload workflow, cache sync & error semantics', () => {
    it('executes presign -> S3 -> confirm, updates cache & Zustand without calling /auth/me, and triggers picker via Change Photo', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      const queryClient = createTestQueryClient();

      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );
      const getCurrentUserSpy = vi.spyOn(authService, 'getCurrentUser');
      const presignSpy = vi
        .spyOn(profileService, 'createProfileImagePresign')
        .mockResolvedValueOnce(samplePresign);
      const s3Spy = vi
        .spyOn(profileService, 'uploadFileToPresignedPost')
        .mockImplementationOnce(async (_presign, _file, options) => {
          options?.onProgress?.(60);
          options?.onProgress?.(100);
        });
      const confirmSpy = vi
        .spyOn(profileService, 'confirmProfileImage')
        .mockResolvedValueOnce(sampleConfirmResult);

      renderProfilePage(queryClient);
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const clickSpy = vi.spyOn(fileInput, 'click');
      await user.click(screen.getByRole('button', { name: /change photo/i }));
      expect(clickSpy).toHaveBeenCalledTimes(1);

      const webpFile = makeFile('avatar.webp', 'image/webp', 4096);
      fireEvent.change(fileInput, { target: { files: [webpFile] } });

      await user.click(screen.getByRole('button', { name: /upload photo/i }));

      expect(
        await screen.findByText('Profile photo updated successfully.'),
      ).toBeInTheDocument();

      expect(presignSpy).toHaveBeenCalledWith({
        purpose: UPLOAD_PURPOSE.USER_PROFILE_IMAGE,
        contentType: 'image/webp',
        fileSize: 4096,
      });
      expect(s3Spy).toHaveBeenCalledWith(
        samplePresign,
        webpFile,
        expect.objectContaining({
          onProgress: expect.any(Function),
          signal: expect.any(AbortSignal),
        }),
      );
      expect(confirmSpy).toHaveBeenCalledWith({
        objectKey: samplePresign.objectKey,
        uploadToken: samplePresign.uploadToken,
      });

      expect(getCurrentUserSpy).not.toHaveBeenCalled();

      // Cache & UI display confirmed URL
      expect(
        queryClient.getQueryData<OwnUserProfile>(profileKeys.own())
          ?.profileImage,
      ).toBe(sampleConfirmResult.profileImageUrl);
      expect(useAuthStore.getState().currentUser?.profileImageUrl).toBe(
        sampleConfirmResult.profileImageUrl,
      );
      expect(
        screen.getByRole('img', { name: 'Rahul Sharma profile photo' }),
      ).toHaveAttribute('src', sampleConfirmResult.profileImageUrl);
    });

    it('disables upload controls and prevents duplicate uploads while in flight', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      let resolveS3!: () => void;
      const presignSpy = vi
        .spyOn(profileService, 'createProfileImagePresign')
        .mockResolvedValueOnce(samplePresign);
      vi.spyOn(profileService, 'uploadFileToPresignedPost').mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveS3 = resolve;
          }),
      );
      const confirmSpy = vi
        .spyOn(profileService, 'confirmProfileImage')
        .mockResolvedValueOnce(sampleConfirmResult);

      renderProfilePage(createTestQueryClient());
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const jpgFile = makeFile('photo.jpg', 'image/jpeg', 2048);
      fireEvent.change(fileInput, { target: { files: [jpgFile] } });

      const uploadBtn = screen.getByRole('button', { name: /upload photo/i });
      await user.click(uploadBtn);

      expect(
        await screen.findByRole('progressbar', {
          name: /profile photo upload progress/i,
        }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /change photo/i })).toBeDisabled();
      expect(
        screen.queryByRole('button', { name: /upload photo/i }),
      ).not.toBeInTheDocument();
      expect(presignSpy).toHaveBeenCalledTimes(1);

      resolveS3();
      expect(
        await screen.findByText('Profile photo updated successfully.'),
      ).toBeInTheDocument();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
    });

    it('stops before S3 when presign fails and stops before confirmation when S3 fails', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      const queryClient = createTestQueryClient();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      const presignSpy = vi
        .spyOn(profileService, 'createProfileImagePresign')
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 503,
            code: 'STORAGE_UNAVAILABLE',
            message: 'Object storage service is currently unavailable.',
            isNetworkError: false,
          }),
        )
        .mockResolvedValueOnce(samplePresign);

      const s3Spy = vi
        .spyOn(profileService, 'uploadFileToPresignedPost')
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: null,
            code: 'NETWORK_ERROR',
            message: 'Unable to upload image to storage.',
            isNetworkError: true,
          }),
        );
      const confirmSpy = vi.spyOn(profileService, 'confirmProfileImage');

      renderProfilePage(queryClient);
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const pngFile = makeFile('photo.png', 'image/png', 2048);
      fireEvent.change(fileInput, { target: { files: [pngFile] } });

      // Attempt 1: presign fails
      await user.click(screen.getByRole('button', { name: /upload photo/i }));
      expect(
        await screen.findByText(
          'Object storage service is currently unavailable.',
        ),
      ).toBeInTheDocument();
      expect(s3Spy).not.toHaveBeenCalled();
      expect(confirmSpy).not.toHaveBeenCalled();

      // Attempt 2: presign succeeds, S3 fails
      await user.click(screen.getByRole('button', { name: /upload photo/i }));
      expect(
        await screen.findByText('Unable to upload image to storage.'),
      ).toBeInTheDocument();
      expect(presignSpy).toHaveBeenCalledTimes(2);
      expect(s3Spy).toHaveBeenCalledTimes(1);
      expect(confirmSpy).not.toHaveBeenCalled();

      // Existing cached image preserved
      expect(
        queryClient.getQueryData<OwnUserProfile>(profileKeys.own())
          ?.profileImage,
      ).toBe(mockProfile.profileImage);
    });

    it('never updates cache on failed confirmation and starts fresh from presign on retry without reusing uploadToken', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      const queryClient = createTestQueryClient();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );

      const secondPresign: PresignUploadResult = {
        ...samplePresign,
        objectKey: 'staging/users/user-123/obj-2.webp',
        uploadToken: 'upload-token-2',
      };

      const presignSpy = vi
        .spyOn(profileService, 'createProfileImagePresign')
        .mockResolvedValueOnce(samplePresign)
        .mockResolvedValueOnce(secondPresign);

      const s3Spy = vi
        .spyOn(profileService, 'uploadFileToPresignedPost')
        .mockResolvedValue(undefined);

      const confirmSpy = vi
        .spyOn(profileService, 'confirmProfileImage')
        .mockRejectedValueOnce(
          new ApiServiceError({
            statusCode: 403,
            code: 'FORBIDDEN',
            message: 'Upload token has already been used.',
            isNetworkError: false,
          }),
        )
        .mockResolvedValueOnce(sampleConfirmResult);

      renderProfilePage(queryClient);
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const webpFile = makeFile('photo.webp', 'image/webp', 2048);
      fireEvent.change(fileInput, { target: { files: [webpFile] } });

      // Attempt 1: confirm fails
      await user.click(screen.getByRole('button', { name: /upload photo/i }));
      expect(
        await screen.findByText(/upload confirmation expired or was unauthorized/i),
      ).toBeInTheDocument();
      expect(
        queryClient.getQueryData<OwnUserProfile>(profileKeys.own())
          ?.profileImage,
      ).toBe(mockProfile.profileImage);

      // Attempt 2: retry must obtain fresh presign + S3 upload + fresh uploadToken
      await user.click(screen.getByRole('button', { name: /upload photo/i }));
      expect(
        await screen.findByText('Profile photo updated successfully.'),
      ).toBeInTheDocument();

      expect(presignSpy).toHaveBeenCalledTimes(2);
      expect(s3Spy).toHaveBeenCalledTimes(2);
      expect(confirmSpy).toHaveBeenNthCalledWith(1, {
        objectKey: 'staging/users/user-123/obj-1.webp',
        uploadToken: 'upload-token-1',
      });
      expect(confirmSpy).toHaveBeenNthCalledWith(2, {
        objectKey: 'staging/users/user-123/obj-2.webp',
        uploadToken: 'upload-token-2',
      });
    });

    it('supports photo upload inside /profile/manage without submitting the profile details form', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );
      const updateProfileSpy = vi.spyOn(profileService, 'updateOwnProfile');
      vi.spyOn(profileService, 'createProfileImagePresign').mockResolvedValueOnce(
        samplePresign,
      );
      vi.spyOn(
        profileService,
        'uploadFileToPresignedPost',
      ).mockResolvedValueOnce(undefined);
      vi.spyOn(profileService, 'confirmProfileImage').mockResolvedValueOnce(
        sampleConfirmResult,
      );

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <MemoryRouter initialEntries={['/profile/manage']}>
            <AppRoutes />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(
        await screen.findByRole('heading', { name: /^edit profile$/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: /profile photo/i }),
      ).toBeInTheDocument();

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      const jpgFile = makeFile('avatar.jpg', 'image/jpeg', 3000);
      fireEvent.change(fileInput, { target: { files: [jpgFile] } });

      await user.click(screen.getByRole('button', { name: /upload photo/i }));

      expect(
        await screen.findByText('Profile photo updated successfully.'),
      ).toBeInTheDocument();
      expect(updateProfileSpy).not.toHaveBeenCalled();
      expect(
        screen.getByRole('heading', { name: /^edit profile$/i }),
      ).toBeInTheDocument();
    });

    it('cancels an in-flight S3 upload cleanly via AbortSignal without calling confirm', async () => {
      const user = userEvent.setup();
      seedAuthenticatedSession();
      vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
        mockProfile,
      );
      vi.spyOn(profileService, 'createProfileImagePresign').mockResolvedValueOnce(
        samplePresign,
      );

      vi.spyOn(profileService, 'uploadFileToPresignedPost').mockImplementationOnce(
        (_presign, _file, options) =>
          new Promise<void>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => {
              reject(
                new ApiServiceError({
                  statusCode: null,
                  code: 'UPLOAD_CANCELLED',
                  message: 'Photo upload was cancelled.',
                  isNetworkError: false,
                }),
              );
            });
          }),
      );
      const confirmSpy = vi.spyOn(profileService, 'confirmProfileImage');

      renderProfilePage(createTestQueryClient());
      await screen.findByRole('heading', { name: 'Rahul Sharma' });

      const fileInput = screen.getByLabelText(/choose profile image file/i);
      fireEvent.change(fileInput, {
        target: { files: [makeFile('photo.webp', 'image/webp', 2048)] },
      });

      await user.click(screen.getByRole('button', { name: /upload photo/i }));
      const cancelUploadBtn = await screen.findByRole('button', {
        name: /cancel upload/i,
      });
      await user.click(cancelUploadBtn);

      expect(
        await screen.findByText(/photo upload was cancelled/i),
      ).toBeInTheDocument();
      expect(confirmSpy).not.toHaveBeenCalled();
    });
  });
});
