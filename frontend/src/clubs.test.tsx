import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { ApiServiceError } from './services/api';
import { authService } from './services/auth.service';
import { clubService } from './services/club.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type {
  ClubDetail,
  ClubSummary,
  ManagerApplication,
} from './types/club.types';

const baseUser: AuthSessionUser = {
  id: 'user-club-1',
  userName: 'kerala_coach',
  displayName: 'Rahul Menon',
  email: 'rahul@trytrial.in',
  role: USER_ROLE.USER,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: 'Kochi',
  showOnlineStatus: true,
  hasPlayerProfile: false,
  activeClubMembership: null,
};

const sampleApprovedApp: ManagerApplication = {
  id: 'app-approved-1',
  userId: baseUser.id,
  reason: 'Licensed grassroot coach',
  hasProofDocument: true,
  proposedClubName: 'Kochi United FC',
  proposedDescription: 'Community football club',
  proposedLocation: 'Kaloor, Kochi',
  proposedDistrict: 'Ernakulam',
  proposedContactEmail: 'info@kochiunited.in',
  proposedContactPhone: '+91 9876543210',
  proposedLogoUrl: null,
  proposedCoverImageUrl: null,
  status: 'APPROVED',
  reviewedAt: '2026-12-28T10:00:00.000Z',
  rejectionReason: null,
  eligibleToReapplyAt: null,
  clubId: null,
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const sampleClubSummary: ClubSummary = {
  id: 'club-1',
  name: 'Kochi United FC',
  description: 'Premier amateur football club in Ernakulam.',
  logoUrl: null,
  coverImageUrl: null,
  location: 'Kaloor, Kochi',
  district: 'Ernakulam',
  status: 'ACTIVE',
  activeMemberCount: 14,
  createdAt: '2026-12-29T10:00:00.000Z',
};

const sampleClubDetail: ClubDetail = {
  ...sampleClubSummary,
  contactEmail: 'info@kochiunited.in',
  contactPhone: '+91 9876543210',
  manager: {
    userId: baseUser.id,
    userName: baseUser.userName,
    displayName: baseUser.displayName,
    profileImageUrl: null,
  },
  updatedAt: '2026-12-29T10:00:00.000Z',
};

function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { retry: false, gcTime: 0 },
    mutations: { retry: false },
  });
  return client;
}

function renderAppRoute(initialRoute: string, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TryTrial Module 3 — Manager Applications, Club Discovery, Creation & Management', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: 'test-access-token',
      currentUser: baseUser,
      isAuthenticated: true,
      isRestoringSession: false,
    });
    vi.spyOn(authService, 'getCurrentUser').mockResolvedValue({
      id: baseUser.id,
      email: baseUser.email,
      role: baseUser.role,
      status: baseUser.status,
      emailVerifiedAt: baseUser.emailVerifiedAt,
      profile: {
        userName: baseUser.userName,
        displayName: baseUser.displayName,
        profileImageUrl: baseUser.profileImageUrl,
        location: baseUser.location,
        showOnlineStatus: baseUser.showOnlineStatus,
      },
      hasPlayerProfile: baseUser.hasPlayerProfile,
      activeClubMembership: baseUser.activeClubMembership,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('validates proof document and submits manager application via staged S3 upload', async () => {
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'getMyManagerApplications').mockResolvedValue({
      currentStatus: null,
      eligibleToReapplyAt: null,
      applications: [],
    });
    const uploadSpy = vi
      .spyOn(clubService, 'uploadFileToStagedS3')
      .mockResolvedValue({
        objectKey: 'staging/proof.pdf',
        uploadToken: 'token-123',
      });
    const submitSpy = vi
      .spyOn(clubService, 'submitManagerApplication')
      .mockResolvedValue({
        ...sampleApprovedApp,
        status: 'PENDING',
        reviewedAt: null,
      });

    const user = userEvent.setup();
    renderAppRoute('/clubs/apply', createTestQueryClient());

    await screen.findByRole('heading', { name: /apply to manage a club/i });

    await user.type(
      screen.getByLabelText(/proposed club name/i),
      'Kochi United FC',
    );
    await user.type(
      screen.getByLabelText(/club location/i),
      'Kaloor, Kochi',
    );

    // Submitting without proof document shows validation error
    await user.click(
      screen.getByRole('button', { name: /submit application/i }),
    );
    expect(
      await screen.findByText(/supporting proof document/i),
    ).toBeInTheDocument();
    expect(submitSpy).not.toHaveBeenCalled();

    // Attach valid PDF proof document and submit
    const pdfFile = new File(['%PDF-1.4'], 'club-license.pdf', {
      type: 'application/pdf',
    });
    await user.upload(screen.getByLabelText(/proof document/i), pdfFile);
    await user.click(
      screen.getByRole('button', { name: /submit application/i }),
    );

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith({
        purpose: 'MANAGER_PROOF_DOCUMENT',
        file: pdfFile,
      });
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          proposedClubName: 'Kochi United FC',
          proposedLocation: 'Kaloor, Kochi',
          proposedDistrict: 'Ernakulam',
          proofDocumentKey: 'staging/proof.pdf',
          proofUploadToken: 'token-123',
        }),
      );
    });
  });

  it('opens proof URL and renders Create Club CTA for approved applications', async () => {
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'getMyManagerApplications').mockResolvedValue({
      currentStatus: 'APPROVED',
      eligibleToReapplyAt: null,
      applications: [sampleApprovedApp],
    });
    const proofSpy = vi
      .spyOn(clubService, 'getManagerApplicationProofUrl')
      .mockResolvedValue({
        downloadUrl: 'https://s3.example.com/signed-proof.pdf',
        expiresInSeconds: 300,
      });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const user = userEvent.setup();
    renderAppRoute('/clubs/apply', createTestQueryClient());

    expect(await screen.findByText('Kochi United FC')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /create club/i }),
    ).toHaveAttribute(
      'href',
      `/clubs/create?applicationId=${sampleApprovedApp.id}`,
    );

    await user.click(screen.getByRole('button', { name: /view proof/i }));
    await waitFor(() => {
      expect(proofSpy).toHaveBeenCalledWith(sampleApprovedApp.id);
      expect(openSpy).toHaveBeenCalledWith(
        'https://s3.example.com/signed-proof.pdf',
        '_blank',
        'noopener,noreferrer',
      );
    });
  });

  it('discovers clubs with district filter and sorting', async () => {
    const discoverSpy = vi
      .spyOn(clubService, 'discoverClubs')
      .mockResolvedValue({
        items: [sampleClubSummary],
        pagination: {
          page: 1,
          limit: 12,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    const user = userEvent.setup();
    renderAppRoute('/clubs', createTestQueryClient());

    expect(await screen.findByText('Kochi United FC')).toBeInTheDocument();
    expect(screen.getByText(/14 active members/i)).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/kerala district/i),
      'Kozhikode',
    );
    await user.selectOptions(screen.getByLabelText(/sort by/i), 'name');

    await waitFor(() => {
      expect(discoverSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          district: 'Kozhikode',
          sortBy: 'name',
          page: 1,
        }),
      );
    });
  });

  it('creates club from approved application and navigates to club detail', async () => {
    vi.spyOn(clubService, 'getMyManagerApplications').mockResolvedValue({
      currentStatus: 'APPROVED',
      eligibleToReapplyAt: null,
      applications: [sampleApprovedApp],
    });
    const createSpy = vi
      .spyOn(clubService, 'createClub')
      .mockResolvedValue({
        club: sampleClubDetail,
        membership: {
          id: 'mem-1',
          clubId: sampleClubDetail.id,
          userId: baseUser.id,
          role: 'MANAGER',
          status: 'ACTIVE',
          joinedAt: '2026-12-29T10:00:00.000Z',
        },
      });
    vi.spyOn(clubService, 'getClubDetail').mockResolvedValue(sampleClubDetail);
    vi.spyOn(clubService, 'listActiveClubMembers').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'listOwnJoinRequests').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const user = userEvent.setup();
    renderAppRoute(
      `/clubs/create?applicationId=${sampleApprovedApp.id}`,
      createTestQueryClient(),
    );

    await screen.findByRole('heading', { name: /create your club/i });
    await user.click(screen.getByRole('button', { name: /^create club$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationId: sampleApprovedApp.id,
          name: 'Kochi United FC',
          district: 'Ernakulam',
        }),
      );
    });

    expect(
      await screen.findByRole('heading', { name: 'Kochi United FC' }),
    ).toBeInTheDocument();
  });

  it('edits operational club fields and surfaces 422 CLUB_HAS_ACTIVE_PLAYERS on deactivation', async () => {
    vi.spyOn(clubService, 'getClubDetail').mockResolvedValue(sampleClubDetail);
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue({
      membership: {
        id: 'mem-1',
        clubId: sampleClubDetail.id,
        userId: baseUser.id,
        role: 'MANAGER',
        status: 'ACTIVE',
        joinedAt: '2026-12-29T10:00:00.000Z',
      },
      club: {
        id: sampleClubDetail.id,
        name: sampleClubDetail.name,
        district: sampleClubDetail.district,
        logoUrl: null,
        status: 'ACTIVE',
      },
    });
    vi.spyOn(clubService, 'listActiveClubMembers').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listSentInvitations').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listClubJoinRequests').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listClubMembershipHistory').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'getCurrentManagerTransfer').mockRejectedValue(
      new ApiServiceError({
        statusCode: 404,
        code: 'MANAGER_TRANSFER_NOT_FOUND',
        message: 'No transfer',
        isNetworkError: false,
      }),
    );
    const updateSpy = vi
      .spyOn(clubService, 'updateClub')
      .mockResolvedValue({ ...sampleClubDetail, location: 'Edappally, Kochi' });
    vi.spyOn(clubService, 'deactivateClub').mockRejectedValue(
      new ApiServiceError({
        statusCode: 422,
        code: 'CLUB_HAS_ACTIVE_PLAYERS',
        message: 'Cannot deactivate while active players remain.',
        isNetworkError: false,
      }),
    );

    const user = userEvent.setup();
    renderAppRoute(
      `/clubs/${sampleClubDetail.id}/manage`,
      createTestQueryClient(),
    );

    await screen.findByRole('heading', {
      name: /manage kochi united fc/i,
    });

    const locationInput = screen.getByLabelText(/location \*/i);
    await user.clear(locationInput);
    await user.type(locationInput, 'Edappally, Kochi');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        sampleClubDetail.id,
        expect.objectContaining({ location: 'Edappally, Kochi' }),
      );
    });
    expect(
      await screen.findByText(/club details updated successfully/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /deactivate club/i }));
    await user.click(
      screen.getByRole('button', { name: /confirm deactivation/i }),
    );
    expect(
      await screen.findByText(/cannot deactivate this club while active players remain/i),
    ).toBeInTheDocument();
  });

  it('shows rejection reason and enforces active 30-day cooldown before reapplication', async () => {
    const futureEligibleAt = new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000,
    ).toISOString();
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'getMyManagerApplications').mockResolvedValue({
      currentStatus: 'REJECTED',
      eligibleToReapplyAt: futureEligibleAt,
      applications: [
        {
          ...sampleApprovedApp,
          id: 'app-rejected-1',
          status: 'REJECTED',
          rejectionReason: 'Proof document was unreadable.',
          eligibleToReapplyAt: futureEligibleAt,
        },
      ],
    });

    renderAppRoute('/clubs/apply', createTestQueryClient());

    expect(
      await screen.findByText(/30-day reapplication cooldown is active/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/proof document was unreadable\./i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /submit application/i }),
    ).toBeDisabled();
  });

  it('allows reapplication after 30-day cooldown expires while keeping rejected history', async () => {
    const pastEligibleAt = new Date(
      Date.now() - 24 * 60 * 60 * 1000,
    ).toISOString();
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue(null);
    vi.spyOn(clubService, 'getMyManagerApplications').mockResolvedValue({
      currentStatus: 'REJECTED',
      eligibleToReapplyAt: pastEligibleAt,
      applications: [
        {
          ...sampleApprovedApp,
          id: 'app-rejected-old',
          status: 'REJECTED',
          rejectionReason: 'Expired registration certificate.',
          eligibleToReapplyAt: pastEligibleAt,
        },
      ],
    });
    vi.spyOn(clubService, 'uploadFileToStagedS3').mockResolvedValue({
      objectKey: 'staging/manager-proofs/new-proof.pdf',
      uploadToken: 'token-reapply',
    });
    const submitSpy = vi
      .spyOn(clubService, 'submitManagerApplication')
      .mockResolvedValue({
        ...sampleApprovedApp,
        id: 'app-pending-new',
        status: 'PENDING',
        reviewedAt: null,
      });

    const user = userEvent.setup();
    renderAppRoute('/clubs/apply', createTestQueryClient());

    expect(
      await screen.findByText(/expired registration certificate\./i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/30-day reapplication cooldown is active/i),
    ).not.toBeInTheDocument();

    const submitButton = screen.getByRole('button', {
      name: /submit application/i,
    });
    expect(submitButton).toBeEnabled();

    await user.type(
      screen.getByLabelText(/proposed club name/i),
      'Kochi United FC',
    );
    await user.type(
      screen.getByLabelText(/club location/i),
      'Kaloor, Kochi',
    );
    const pdfFile = new File(['%PDF-1.4'], 'renewed-cert.pdf', {
      type: 'application/pdf',
    });
    await user.upload(screen.getByLabelText(/proof document/i), pdfFile);
    await user.click(submitButton);

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('invites player by username on ManageClubPage, validates input, prevents duplicate submit, and surfaces API errors', async () => {
    vi.spyOn(clubService, 'getClubDetail').mockResolvedValue(sampleClubDetail);
    vi.spyOn(clubService, 'getMyActiveMembership').mockResolvedValue({
      membership: {
        id: 'mem-1',
        clubId: sampleClubDetail.id,
        userId: baseUser.id,
        role: 'MANAGER',
        status: 'ACTIVE',
        joinedAt: '2026-12-29T10:00:00.000Z',
      },
      club: {
        id: sampleClubDetail.id,
        name: sampleClubDetail.name,
        district: sampleClubDetail.district,
        logoUrl: null,
        status: 'ACTIVE',
      },
    });
    vi.spyOn(clubService, 'listActiveClubMembers').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listSentInvitations').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listClubJoinRequests').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'listClubMembershipHistory').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(clubService, 'getCurrentManagerTransfer').mockRejectedValue(
      new ApiServiceError({
        statusCode: 404,
        code: 'MANAGER_TRANSFER_NOT_FOUND',
        message: 'No transfer',
        isNetworkError: false,
      }),
    );

    const inviteSpy = vi
      .spyOn(clubService, 'inviteUser')
      .mockRejectedValueOnce(
        new ApiServiceError({
          statusCode: 404,
          code: 'USER_NOT_FOUND',
          message: 'Target user was not found.',
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce({
        id: 'inv-new-1',
        clubId: sampleClubDetail.id,
        invitedUserId: 'player-2',
        invitedBy: baseUser.id,
        status: 'PENDING',
        expiresAt: '2027-01-05T00:00:00.000Z',
        respondedAt: null,
        createdAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      });

    const user = userEvent.setup();
    renderAppRoute(
      `/clubs/${sampleClubDetail.id}/manage`,
      createTestQueryClient(),
    );

    const usernameInput = await screen.findByLabelText(/player username/i);
    expect(screen.queryByLabelText(/target user id/i)).not.toBeInTheDocument();

    // Required username validation
    await user.click(screen.getByRole('button', { name: /send invitation/i }));
    expect(await screen.findByText(/username is required/i)).toBeInTheDocument();
    expect(inviteSpy).not.toHaveBeenCalled();

    // Unknown username surfaces backend 404 error
    await user.type(usernameInput, '  Unknown_Player  ');
    await user.click(screen.getByRole('button', { name: /send invitation/i }));
    await waitFor(() => {
      expect(inviteSpy).toHaveBeenCalledWith(
        sampleClubDetail.id,
        'unknown_player',
      );
    });
    expect(
      await screen.findByText(/target user was not found/i),
    ).toBeInTheDocument();

    // Valid username sends invitation and shows success
    await user.clear(usernameInput);
    await user.type(usernameInput, 'Arjun_RW');
    await user.click(screen.getByRole('button', { name: /send invitation/i }));
    await waitFor(() => {
      expect(inviteSpy).toHaveBeenLastCalledWith(
        sampleClubDetail.id,
        'arjun_rw',
      );
    });
    expect(
      await screen.findByText(/club invitation sent\./i),
    ).toBeInTheDocument();
  });
});
