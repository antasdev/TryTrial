import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { Avatar } from './components/atoms/Avatar';
import { PlayerAboutCard } from './components/organisms/profile/PlayerAboutCard';
import { createQueryClient } from './lib/queryClient';
import { ProfilePage } from './pages/ProfilePage';
import { ApiServiceError } from './services/api';
import { authService } from './services/auth.service';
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
  hasPlayerProfile: false,
  activeClubMembership: null,
};

const mockProfile: OwnUserProfile = {
  id: 'user-123',
  userName: 'rahul_striker9',
  displayName: 'Rahul Sharma',
  phoneNo: '+91 9876543210',
  dateOfBirth: '2002-05-14',
  profileImage: 'https://cdn.trytrial.in/avatars/rahul.webp',
  bio: 'Centre-forward focused on quick transitions and pressing.',
  location: 'Bengaluru, India',
  showOnlineStatus: true,
  lastSeenAt: '2026-12-28T09:30:00.000Z',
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
    </QueryClientProvider>
  );
}

function renderRoutes(initialRoute: string, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('TryTrial Part 3 - Profile Query & Viewing UI', () => {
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

  it('fetches GET /users/me/profile when authenticated and skips when unauthenticated', async () => {
    const unauthSpy = vi.spyOn(profileService, 'getOwnProfile');
    const unauthClient = createTestQueryClient();

    const { unmount } = renderProfilePage(unauthClient);
    expect(unauthSpy).not.toHaveBeenCalled();
    unmount();

    unauthSpy.mockResolvedValueOnce(mockProfile);
    seedAuthenticatedSession();
    const authClient = createTestQueryClient();

    renderProfilePage(authClient);

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();
    expect(unauthSpy).toHaveBeenCalledTimes(1);
  });

  it('displays loading indicator while profile query is pending', () => {
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockImplementation(
      () => new Promise(() => {})
    );

    renderProfilePage(createTestQueryClient());

    expect(
      screen.getByText('Loading your TryTrial profile...')
    ).toBeInTheDocument();
  });

  it('shows recoverable error state and retries when GET /users/me/profile fails', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    const getProfileSpy = vi
      .spyOn(profileService, 'getOwnProfile')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 500,
          code: 'SERVER_ERROR',
          message: 'Upstream profile service unavailable.',
          isNetworkError: false,
        })
      )
      .mockResolvedValueOnce(mockProfile);

    renderProfilePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Unable to Load Profile' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Upstream profile service unavailable.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();
    expect(getProfileSpy).toHaveBeenCalledTimes(2);
  });

  it('handles 404 PROFILE_NOT_FOUND explicitly without showing an empty profile', async () => {
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PROFILE_NOT_FOUND',
        message: 'Profile not found.',
        isNetworkError: false,
      })
    );

    renderProfilePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Profile Not Found' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/user profile record could not be found/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /retry/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /back to passport/i })
    ).toHaveAttribute('href', '/passport');
  });

  it('displays Unable to Load Profile with exact error message for 404 RESOURCE_NOT_FOUND instead of Profile Not Found', async () => {
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'RESOURCE_NOT_FOUND',
        message: 'Cannot GET /api/v1/users/me/profile',
        isNetworkError: false,
      })
    );

    renderProfilePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Unable to Load Profile' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Profile Not Found' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Cannot GET /api/v1/users/me/profile')
    ).toBeInTheDocument();
  });

  it('preserves standard Unable to Load Profile error handling when 401 UNAUTHORIZED surfaces', async () => {
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Authentication token is missing, invalid, or expired.',
        isNetworkError: false,
      })
    );

    renderProfilePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Unable to Load Profile' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Profile Not Found' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Authentication token is missing, invalid, or expired.')
    ).toBeInTheDocument();
  });

  it('renders general user profile header, omits private phone/DOB/email, displays empty club state, valid footer links, and optional Player Profile tab without Posts/Statistics', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile
    );
    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      })
    );

    renderProfilePage(createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();
    expect(screen.getAllByText('@rahul_striker9').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Bengaluru, India').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(
        'Centre-forward focused on quick transitions and pressing.'
      ).length
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/last seen 28 dec 2026, 09:30 utc/i)).toBeInTheDocument();

    // Private fields must NOT be exposed on /profile
    expect(screen.queryByText('+91 9876543210')).not.toBeInTheDocument();
    expect(screen.queryByText('14 May 2002')).not.toBeInTheDocument();
    expect(screen.queryByText('2002-05-14')).not.toBeInTheDocument();
    expect(screen.queryByText('rahul@trytrial.in')).not.toBeInTheDocument();
    expect(screen.queryByText(/footballhub/i)).not.toBeInTheDocument();

    const photo = screen.getByRole('img', {
      name: 'Rahul Sharma profile photo',
    });
    expect(photo).toHaveAttribute(
      'src',
      'https://cdn.trytrial.in/avatars/rahul.webp'
    );

    expect(
      screen.getByRole('link', { name: /edit profile/i })
    ).toHaveAttribute('href', '/profile/manage');

    // Honest empty Club Membership sidebar
    expect(
      screen.getByRole('heading', { name: /club information/i })
    ).toBeInTheDocument();
    expect(screen.getByText('No Active Club')).toBeInTheDocument();

    // Profile navigation tabs (About + optional Football Profile; Posts and Statistics removed)
    const aboutTab = screen.getByRole('tab', { name: /^about$/i });
    const footballTab = screen.getByRole('tab', { name: /football profile/i });

    expect(
      screen.queryByRole('tab', { name: /posts/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: /statistics/i })
    ).not.toBeInTheDocument();

    expect(aboutTab).toHaveAttribute('aria-selected', 'true');

    aboutTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(footballTab).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByRole('heading', { name: /football profile \(optional\)/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/a football profile is optional on trytrial/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /create football profile/i })
    ).toHaveAttribute('href', '/players/profile/create');
    expect(screen.queryByText(/preferred foot/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/goals/i)).not.toBeInTheDocument();

    // Footer links point exclusively to real TryTrial routes
    const footer = screen.getByRole('contentinfo');
    expect(footer).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Digital Passport' })
    ).toHaveAttribute('href', '/passport');
    expect(
      screen.getByRole('link', { name: 'User Profile' })
    ).toHaveAttribute('href', '/profile');
    expect(
      screen.getByRole('link', { name: 'Profile Management' })
    ).toHaveAttribute('href', '/profile/manage');
  });

  it('hides lastSeenAt when showOnlineStatus is false and renders graceful fallbacks for null fields', () => {
    const sparseProfile: OwnUserProfile = {
      id: 'user-123',
      userName: 'rahul_striker9',
      displayName: 'Rahul Sharma',
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: '2026-12-28T09:30:00.000Z',
    };

    render(<PlayerAboutCard profile={sparseProfile} />);

    expect(screen.getByText('Location not specified')).toBeInTheDocument();
    expect(screen.getByText('No bio added yet.')).toBeInTheDocument();
    expect(screen.getByText('Online status hidden')).toBeInTheDocument();
    expect(screen.queryByText(/last seen/i)).not.toBeInTheDocument();
  });

  it('renders uppercase initials fallback when profileImage is missing', () => {
    render(<Avatar src={null} name="Rahul Sharma" />);

    const fallback = screen.getByRole('img', { name: 'Rahul Sharma avatar' });
    expect(fallback).toHaveTextContent('RS');
  });

  it('falls back to initials when avatar image fails to load', () => {
    render(
      <Avatar
        src="https://cdn.trytrial.in/avatars/broken.webp"
        name="Rahul Sharma"
        alt="Rahul Sharma profile photo"
      />
    );

    const img = screen.getByRole('img', { name: 'Rahul Sharma profile photo' });
    fireEvent.error(img);

    expect(screen.queryByRole('img', { name: 'Rahul Sharma profile photo' })).toHaveTextContent('RS');
  });

  it('supports authenticated header navigation and logout action', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValue(mockProfile);
    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );
    const logoutSpy = vi
      .spyOn(authService, 'logout')
      .mockResolvedValueOnce({ loggedOut: true });

    renderRoutes('/profile', createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();

    const passportLink = screen.getByRole('link', { name: /^passport$/i });
    const profileLink = screen.getByRole('link', { name: /^profile$/i });
    expect(passportLink).toHaveAttribute('href', '/passport');
    expect(profileLink).toHaveAttribute('href', '/profile');
    expect(profileLink).toHaveAttribute('aria-current', 'page');

    await user.click(passportLink);
    const viewProfileFromPassport = await screen.findByRole('link', {
      name: /view profile/i,
    });
    expect(viewProfileFromPassport).toHaveAttribute('href', '/profile');

    await user.click(viewProfileFromPassport);
    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /log out/i }));
    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('redirects unauthenticated users from /profile to /login', async () => {
    renderRoutes('/profile', createTestQueryClient());

    expect(
      await screen.findByRole('heading', { name: /sign in to trytrial/i })
    ).toBeInTheDocument();
  });

  it('navigates from Passport page to Profile page via VIEW PROFILE', async () => {
    const user = userEvent.setup();
    seedAuthenticatedSession();
    vi.spyOn(profileService, 'getOwnProfile').mockResolvedValueOnce(
      mockProfile
    );
    vi.spyOn(playerService, 'getMyPlayerProfile').mockRejectedValueOnce(
      new ApiServiceError({
        statusCode: 404,
        code: 'PLAYER_PROFILE_NOT_FOUND',
        message: 'Player profile was not found.',
        isNetworkError: false,
      }),
    );

    renderRoutes('/passport', createTestQueryClient());

    const viewProfileLink = await screen.findByRole('link', {
      name: /view profile/i,
    });
    expect(viewProfileLink).toHaveAttribute('href', '/profile');

    await user.click(viewProfileLink);

    expect(
      await screen.findByRole('heading', { name: 'Rahul Sharma' })
    ).toBeInTheDocument();
  });
});
