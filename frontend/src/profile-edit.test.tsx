import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { profileKeys } from './hooks/useOwnProfile';
import { createQueryClient } from './lib/queryClient';
import { ProfileManagePage } from './pages/ProfileManagePage';
import { ApiServiceError } from './services/api';
import { playerService } from './services/player.service';
import { profileService } from './services/profile.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type { OwnUserProfile } from './types/profile.types';

const mockUser: AuthSessionUser = {
  id: 'user-123',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  email: 'rahul@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: 'https://cdn.trytrial.in/avatars/rahul.webp',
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
  profileImage: 'https://cdn.trytrial.in/avatars/rahul.webp',
  bio: 'Centre-forward focused on quick transitions.',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T09:30:00.000Z',
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: {
      staleTime: 60_000,
      retry: false,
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

function renderManagePage(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile/manage']}>
        <ProfileManagePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderRoutes(initialRoute: string, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TryTrial Profile Management (/profile/manage), Editing & Privacy Sync', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: null,
      currentUser: null,
      isAuthenticated: false,
      isRestoringSession: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users from /profile/manage to /login', async () => {
    renderRoutes('/profile/manage', createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: /sign in to trytrial/i }),
    ).toBeInTheDocument();
  });

  it('navigates between /profile Edit Profile and /profile/manage Back to Profile', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValue(mockProfile);

    renderRoutes('/profile', createTestQueryClient());

    const editLink = await screen.findByRole('link', { name: /edit profile/i });
    expect(editLink).toHaveAttribute('href', '/profile/manage');

    await user.click(editLink);

    expect(
      await screen.findByRole('heading', { name: /profile management/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /profile management sections/i }),
    ).toBeInTheDocument();

    const backLink = screen.getByRole('link', { name: /back to profile/i });
    expect(backLink).toHaveAttribute('href', '/profile');

    await user.click(backLink);

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' }),
    ).toBeInTheDocument();
  });

  it('populates form defaults from profile, handles nullable fields, separates Privacy switch, and updates bio character counter', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();

    const nullableProfile: OwnUserProfile = {
      ...mockProfile,
      phoneNo: null,
      dateOfBirth: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
    };

    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      nullableProfile,
    );

    renderManagePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: /^edit profile$/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/username/i)).toHaveValue('rahul_striker9');
    expect(screen.getByLabelText(/display name/i)).toHaveValue('Rahul Sharma');
    expect(screen.getByLabelText(/phone number/i)).toHaveValue('');
    expect(screen.getByLabelText(/date of birth/i)).toHaveValue('');
    expect(screen.getByLabelText(/location/i)).toHaveValue('');
    expect(screen.getByLabelText(/^bio/i)).toHaveValue('');
    expect(
      screen.getByLabelText(/^bio/i).getAttribute('placeholder') ?? '',
    ).not.toMatch(/preferred foot|position/i);
    expect(
      screen.getByRole('switch', { name: /show online status/i }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.queryByRole('checkbox', { name: /show online status/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.getByText('0/500')).toBeInTheDocument();

    // Unavailable placeholder cards present honestly without fake interactive toggles
    expect(
      screen.getByRole('heading', { name: /blocked users/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /security & password/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /account control/i }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^bio/i), 'Left winger');
    expect(screen.getByText('11/500')).toBeInTheDocument();
  });

  it('validates all editable fields client-side without calling updateOwnProfile', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );
    const updateSpy = vi.spyOn(profileService, 'updateOwnProfile');

    renderManagePage(createTestQueryClient());

    await screen.findByRole('heading', { name: /^edit profile$/i });

    const userNameInput = screen.getByLabelText(/username/i);
    const displayNameInput = screen.getByLabelText(/display name/i);
    const phoneInput = screen.getByLabelText(/phone number/i);
    const dobInput = screen.getByLabelText(/date of birth/i);
    const locationInput = screen.getByLabelText(/location/i);
    const bioInput = screen.getByLabelText(/^bio/i);

    await user.clear(userNameInput);
    await user.type(userNameInput, '12');

    await user.clear(displayNameInput);
    await user.type(displayNameInput, 'A');

    await user.clear(phoneInput);
    await user.type(phoneInput, 'not-a-phone');

    fireEvent.change(dobInput, { target: { value: '1890-01-01' } });
    fireEvent.change(locationInput, { target: { value: 'x'.repeat(151) } });
    fireEvent.change(bioInput, { target: { value: 'b'.repeat(501) } });

    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(
      await screen.findByText(/username must be at least 3 characters long/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/display name must be at least 2 characters long/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/phone number may contain only digits/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/date of birth must be a valid yyyy-mm-dd calendar date/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/location must not exceed 150 characters/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/bio must not exceed 500 characters/i),
    ).toBeInTheDocument();

    const underageYear = new Date().getUTCFullYear() - 10;
    fireEvent.change(dobInput, { target: { value: `${underageYear}-01-01` } });
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText(/user must be at least 13 years old/i),
    ).toBeInTheDocument();

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('sends only changed personal fields, converts cleared fields to null, and persists separated online status toggle without unsupported fields', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );

    const afterInfoSave: OwnUserProfile = {
      ...mockProfile,
      displayName: 'Rahul V. Sharma',
      phoneNo: null,
      bio: null,
    };

    const afterPrivacyToggle: OwnUserProfile = {
      ...afterInfoSave,
      showOnlineStatus: false,
    };

    const updateSpy = vi
      .spyOn(profileService, 'updateOwnProfile')
      .mockResolvedValueOnce(afterInfoSave)
      .mockResolvedValueOnce(afterPrivacyToggle);

    renderManagePage(createTestQueryClient());

    await screen.findByRole('heading', { name: /^edit profile$/i });

    await user.clear(screen.getByLabelText(/display name/i));
    await user.type(screen.getByLabelText(/display name/i), 'Rahul V. Sharma');
    await user.clear(screen.getByLabelText(/phone number/i));
    await user.clear(screen.getByLabelText(/^bio/i));

    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenNthCalledWith(1, {
      displayName: 'Rahul V. Sharma',
      phoneNo: null,
      bio: null,
    });
    expect(
      await screen.findByText(/profile information updated successfully/i),
    ).toBeInTheDocument();

    // Toggle separated Online Status switch -> sends strictly { showOnlineStatus: false }
    const onlineSwitch = screen.getByRole('switch', {
      name: /show online status/i,
    });
    expect(onlineSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(onlineSwitch);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(2);
    });
    expect(updateSpy).toHaveBeenNthCalledWith(2, { showOnlineStatus: false });
    expect(
      await screen.findByText(/online status is now hidden/i),
    ).toBeInTheDocument();
    expect(onlineSwitch).toHaveAttribute('aria-checked', 'false');
    expect(useAuthStore.getState().currentUser?.showOnlineStatus).toBe(false);
  });

  it('does not call API when unchanged and discards unsaved edits cleanly on Cancel returning to /profile', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );
    const updateSpy = vi.spyOn(profileService, 'updateOwnProfile');

    renderRoutes('/profile/manage', createTestQueryClient());

    await screen.findByRole('heading', { name: /^edit profile$/i });

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText(/no changes detected/i),
    ).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/display name/i));
    await user.type(screen.getByLabelText(/display name/i), 'Unsaved Alias');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Unsaved Alias')).not.toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('prevents duplicate submissions while PATCH mutation is pending', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );

    let resolveMutation!: (value: OwnUserProfile) => void;
    const updateSpy = vi
      .spyOn(profileService, 'updateOwnProfile')
      .mockImplementation(
        () =>
          new Promise<OwnUserProfile>((resolve) => {
            resolveMutation = resolve;
          }),
      );

    renderManagePage(createTestQueryClient());

    await screen.findByRole('heading', { name: /^edit profile$/i });
    await user.clear(screen.getByLabelText(/location/i));
    await user.type(screen.getByLabelText(/location/i), 'Mumbai, India');

    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    await user.click(saveBtn);
    await user.click(saveBtn);

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole('button', { name: /saving changes\.\.\./i }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(
      screen.getByRole('switch', { name: /show online status/i }),
    ).toBeDisabled();

    resolveMutation({ ...mockProfile, location: 'Mumbai, India' });

    expect(
      await screen.findByText(/profile information updated successfully/i),
    ).toBeInTheDocument();
  });

  it('handles 409 USERNAME_TAKEN, 400 VALIDATION_ERROR, 403 ACCOUNT_SUSPENDED, network failure, and server errors while preserving user edits', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );

    const updateSpy = vi
      .spyOn(profileService, 'updateOwnProfile')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 409,
          code: 'USERNAME_TAKEN',
          message: 'This username is already taken.',
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: [
            { field: 'phoneNo', message: 'Phone number format rejected by server.' },
          ],
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 403,
          code: 'ACCOUNT_SUSPENDED',
          message: 'This account has been suspended.',
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: null,
          code: 'NETWORK_ERROR',
          message: 'Unable to reach the TryTrial server.',
          isNetworkError: true,
        }),
      )
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred.',
          isNetworkError: false,
        }),
      );

    renderManagePage(createTestQueryClient());

    await screen.findByRole('heading', { name: /^edit profile$/i });

    await user.clear(screen.getByLabelText(/username/i));
    await user.type(screen.getByLabelText(/username/i), 'taken_handle');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(
      await screen.findByText('This username is already taken.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/username/i)).toHaveValue('taken_handle');

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText('Phone number format rejected by server.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText('This account has been suspended.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText('Unable to reach the TryTrial server.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText('An unexpected error occurred.'),
    ).toBeInTheDocument();

    expect(screen.getByLabelText(/username/i)).toHaveValue('taken_handle');
    expect(updateSpy).toHaveBeenCalledTimes(5);
  });

  it('synchronizes TanStack Query cache and Zustand currentUser summary, preserving auth state and reflecting updates on /profile and PassportPage', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    const queryClient = createTestQueryClient();

    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile,
    );

    const updatedProfile: OwnUserProfile = {
      ...mockProfile,
      userName: 'rahul_captain10',
      displayName: 'Rahul Captain',
      location: 'Kochi, India',
    };

    vi.spyOn(profileService, 'updateOwnProfile').mockResolvedValueOnce(
      updatedProfile,
    );

    renderRoutes('/profile/manage', queryClient);

    await screen.findByRole('heading', { name: /^edit profile$/i });

    await user.clear(screen.getByLabelText(/username/i));
    await user.type(screen.getByLabelText(/username/i), 'rahul_captain10');
    await user.clear(screen.getByLabelText(/display name/i));
    await user.type(screen.getByLabelText(/display name/i), 'Rahul Captain');
    await user.clear(screen.getByLabelText(/location/i));
    await user.type(screen.getByLabelText(/location/i), 'Kochi, India');

    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(
      await screen.findByText(/profile information updated successfully/i),
    ).toBeInTheDocument();

    expect(queryClient.getQueryData<OwnUserProfile>(profileKeys.own())).toEqual(
      updatedProfile,
    );

    const authState = useAuthStore.getState();
    expect(authState.accessToken).toBe('test-access-token');
    expect(authState.isAuthenticated).toBe(true);
    expect(authState.currentUser).toMatchObject({
      id: 'user-123',
      email: 'rahul@trytrial.in',
      role: USER_ROLE.USER,
      status: ACCOUNT_STATUS.ACTIVE,
      emailVerifiedAt: '2026-12-01T10:00:00.000Z',
      hasPlayerProfile: true,
      userName: 'rahul_captain10',
      displayName: 'Rahul Captain',
      location: 'Kochi, India',
    });

    await user.click(screen.getByRole('link', { name: /back to profile/i }));
    expect(
      await screen.findByRole('heading', { name: 'Rahul Captain' }),
    ).toBeInTheDocument();

    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    await user.click(screen.getByRole('link', { name: /^passport$/i }));
    expect(await screen.findByText('Rahul Captain')).toBeInTheDocument();
    expect(screen.getByText('@rahul_captain10')).toBeInTheDocument();
  });
});
