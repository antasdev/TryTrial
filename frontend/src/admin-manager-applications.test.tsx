import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { createQueryClient } from './lib/queryClient';
import { adminManagerApplicationsService } from './services/adminManagerApplications.service';
import { useAuthStore, type AuthSessionUser } from './store/auth.store';
import { ACCOUNT_STATUS, USER_ROLE } from './types/auth.types';
import type {
  AdminManagerApplicationDetail,
  AdminManagerApplicationReviewResult,
  AdminManagerApplicationSummaryItem,
} from './types/club.types';

const adminUser: AuthSessionUser = {
  id: 'admin-1',
  userName: 'admin_chief',
  displayName: 'TryTrial Admin',
  email: 'admin@trytrial.in',
  role: USER_ROLE.ADMIN,
  status: ACCOUNT_STATUS.ACTIVE,
  emailVerifiedAt: '2026-12-01T10:00:00.000Z',
  profileImageUrl: null,
  location: null,
  showOnlineStatus: false,
  hasPlayerProfile: false,
  activeClubMembership: null,
};

const pendingSummary: AdminManagerApplicationSummaryItem = {
  id: 'app-pending-1',
  status: 'PENDING',
  proposedClubName: 'Thrissur FC',
  proposedLocation: 'Swaraj Round, Thrissur',
  proposedDistrict: 'Thrissur',
  createdAt: '2026-12-28T10:00:00.000Z',
  reviewedAt: null,
  applicant: {
    userId: 'user-99',
    userName: 'vijay_fc',
    displayName: 'Vijay Kumar',
    email: 'vijay@trytrial.in',
    status: 'ACTIVE',
  },
};

const pendingDetail: AdminManagerApplicationDetail = {
  id: 'app-pending-1',
  status: 'PENDING',
  reason: 'District league coordinator',
  hasProofDocument: true,
  proposedClubName: 'Thrissur FC',
  proposedDescription: 'Grassroots academy',
  proposedLocation: 'Swaraj Round, Thrissur',
  proposedDistrict: 'Thrissur',
  proposedContactEmail: 'vijay@thrissurfc.in',
  proposedContactPhone: '+91 9876543211',
  proposedLogoUrl: null,
  proposedCoverImageUrl: null,
  reviewedBy: null,
  reviewedAt: null,
  rejectionReason: null,
  clubId: null,
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
  applicant: {
    ...pendingSummary.applicant,
    profileImageUrl: null,
  },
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

describe('TryTrial Module 3 — Admin Manager Application Review', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: 'admin-access-token',
      currentUser: adminUser,
      isAuthenticated: true,
      isRestoringSession: false,
      sessionInitialized: true,
      splashCompleted: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('lists applications, inspects detail, opens proof URL, and approves or rejects with mandatory reason', async () => {
    vi.spyOn(adminManagerApplicationsService, 'listApplications').mockResolvedValue({
      items: [pendingSummary],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(
      adminManagerApplicationsService,
      'getApplicationDetail',
    ).mockResolvedValue(pendingDetail);
    const proofSpy = vi
      .spyOn(adminManagerApplicationsService, 'getProofUrl')
      .mockResolvedValue({
        downloadUrl: 'https://s3.example.com/admin-proof.pdf',
        expiresInSeconds: 300,
      });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const rejectSpy = vi
      .spyOn(adminManagerApplicationsService, 'rejectApplication')
      .mockResolvedValue({
        id: pendingDetail.id,
        userId: pendingDetail.applicant.userId,
        status: 'REJECTED',
        reviewedBy: adminUser.id,
        reviewedAt: '2026-12-30T00:00:00.000Z',
        rejectionReason: 'Incomplete club affiliation document.',
        clubId: null,
      } satisfies AdminManagerApplicationReviewResult);

    const user = userEvent.setup();
    renderAppRoute('/admin/manager-applications', createTestQueryClient());

    expect(await screen.findByText('Thrissur FC')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /inspect/i }));
    expect(
      await screen.findByText(/district league coordinator/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /open proof document/i }),
    );
    await waitFor(() => {
      expect(proofSpy).toHaveBeenCalledWith('app-pending-1');
      expect(openSpy).toHaveBeenCalledWith(
        'https://s3.example.com/admin-proof.pdf',
        '_blank',
        'noopener,noreferrer',
      );
    });

    // Reject without reason triggers validation error
    await user.click(
      screen.getByRole('button', { name: /reject application/i }),
    );
    expect(
      await screen.findByText(/rejection reason is required/i),
    ).toBeInTheDocument();
    expect(rejectSpy).not.toHaveBeenCalled();

    // Provide rejection reason and submit
    await user.type(
      screen.getByLabelText(/reject with mandatory reason/i),
      'Incomplete club affiliation document.',
    );
    await user.click(
      screen.getByRole('button', { name: /reject application/i }),
    );

    await waitFor(() => {
      expect(rejectSpy).toHaveBeenCalledWith(
        'app-pending-1',
        'Incomplete club affiliation document.',
      );
    });
  });
});
