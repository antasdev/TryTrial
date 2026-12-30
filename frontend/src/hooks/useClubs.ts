import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { extractValidationDetails } from '../schemas/auth.schemas';
import { ApiServiceError } from '../services/api';
import { authService } from '../services/auth.service';
import { clubService } from '../services/club.service';
import { useAuthStore } from '../store/auth.store';
import type {
  ClubInvitationStatus,
  ClubJoinRequestStatus,
  ClubManagerTransferDetail,
  ClubMembershipStatus,
  CreateClubRequest,
  DiscoverClubsParams,
  SubmitManagerApplicationRequest,
  UpdateClubRequest,
} from '../types/club.types';
import { playerKeys } from './usePlayerProfile';

export const clubKeys = {
  all: ['clubs'] as const,
  myApplications: () => [...clubKeys.all, 'manager-applications', 'me'] as const,
  discoverLists: () => [...clubKeys.all, 'discover'] as const,
  discover: (params: DiscoverClubsParams) =>
    [...clubKeys.discoverLists(), params] as const,
  details: () => [...clubKeys.all, 'detail'] as const,
  detail: (clubId: string) => [...clubKeys.details(), clubId] as const,
  members: (clubId: string, params?: { role?: 'MANAGER' | 'PLAYER'; page?: number; limit?: number }) =>
    [...clubKeys.detail(clubId), 'members', params ?? {}] as const,
  memberHistory: (
    clubId: string,
    params?: { status?: ClubMembershipStatus; page?: number; limit?: number },
  ) => [...clubKeys.detail(clubId), 'members-history', params ?? {}] as const,
  sentInvitations: (
    clubId: string,
    params?: { status?: ClubInvitationStatus; page?: number; limit?: number },
  ) => [...clubKeys.detail(clubId), 'sent-invitations', params ?? {}] as const,
  clubJoinRequests: (
    clubId: string,
    params?: { status?: ClubJoinRequestStatus; page?: number; limit?: number },
  ) => [...clubKeys.detail(clubId), 'join-requests', params ?? {}] as const,
  currentTransfer: (clubId: string) =>
    [...clubKeys.detail(clubId), 'current-transfer'] as const,
  receivedInvitations: (params?: {
    status?: ClubInvitationStatus;
    page?: number;
    limit?: number;
  }) => [...clubKeys.all, 'received-invitations', params ?? {}] as const,
  ownJoinRequests: (params?: {
    status?: ClubJoinRequestStatus;
    page?: number;
    limit?: number;
  }) => [...clubKeys.all, 'own-join-requests', params ?? {}] as const,
  myActiveMembership: () => [...clubKeys.all, 'my-active-membership'] as const,
  ownMembershipHistory: (params?: { page?: number; limit?: number }) =>
    [...clubKeys.all, 'own-membership-history', params ?? {}] as const,
};

const CLUB_ERROR_MESSAGES: Record<string, string> = {
  CLUB_HAS_ACTIVE_PLAYERS:
    'Cannot deactivate this club while active players remain on the roster. Remove all players first.',
  MANAGER_APPLICATION_COOLDOWN:
    'You must wait 30 days after a rejected application before submitting a new one.',
  MANAGER_APPLICATION_ALREADY_PENDING:
    'You already have a pending manager application under review.',
  ACTIVE_CLUB_MEMBERSHIP_EXISTS:
    'You already belong to an active club. Leave your current club before joining or creating another.',
  CLUB_NAME_DISTRICT_TAKEN:
    'A club with this name already exists or is reserved in the selected district.',
  INVITATION_EXPIRED: 'This invitation has expired and can no longer be used.',
  TRANSFER_EXPIRED: 'This manager transfer request has expired.',
  UNAUTHORIZED_CLUB_ACTION:
    'You do not have permission to perform this club action.',
};

export function mapClubErrorMessage(
  error: unknown,
  fallbackMessage: string,
): string {
  if (error instanceof ApiServiceError) {
    if (error.code === 'VALIDATION_ERROR') {
      const issues = extractValidationDetails(error.details);
      if (issues[0]?.message) {
        return issues[0].message;
      }
    }
    if (error.code && CLUB_ERROR_MESSAGES[error.code]) {
      return CLUB_ERROR_MESSAGES[error.code];
    }
    if (error.message && error.message.trim().length > 0) {
      return error.message;
    }
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallbackMessage;
}

async function syncAfterMembershipChange(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: clubKeys.all }),
    queryClient.invalidateQueries({ queryKey: playerKeys.all }),
  ]);
  try {
    const me = await authService.getCurrentUser();
    useAuthStore.getState().setCurrentUserProfile(me);
  } catch {
    // Non-fatal: active membership queries already invalidated
  }
}

export function useMyManagerApplications(enabled = true) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.myApplications(),
    queryFn: () => clubService.getMyManagerApplications(),
    enabled: isAuthenticated && enabled,
  });
}

export function useDiscoverClubs(params: DiscoverClubsParams, enabled = true) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.discover(params),
    queryFn: () => clubService.discoverClubs(params),
    enabled: isAuthenticated && enabled,
  });
}

export function useClubDetail(clubId: string | undefined) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.detail(clubId ?? ''),
    queryFn: () => clubService.getClubDetail(clubId!),
    enabled: isAuthenticated && Boolean(clubId),
  });
}

export function useActiveClubMembers(
  clubId: string | undefined,
  params: { role?: 'MANAGER' | 'PLAYER'; page?: number; limit?: number } = {
    page: 1,
    limit: 50,
  },
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.members(clubId ?? '', params),
    queryFn: () => clubService.listActiveClubMembers(clubId!, params),
    enabled: isAuthenticated && Boolean(clubId),
  });
}

export function useMyActiveMembership() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.myActiveMembership(),
    queryFn: async () => {
      try {
        return await clubService.getMyActiveMembership();
      } catch (error: unknown) {
        if (error instanceof ApiServiceError && error.statusCode === 404) {
          return null;
        }
        throw error;
      }
    },
    enabled: isAuthenticated,
  });
}

export function useOwnMembershipHistory(
  params: { page?: number; limit?: number } = { page: 1, limit: 20 },
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.ownMembershipHistory(params),
    queryFn: () => clubService.listOwnMembershipHistory(params),
    enabled: isAuthenticated,
  });
}

export function useClubMembershipHistory(
  clubId: string | undefined,
  params: {
    status?: ClubMembershipStatus;
    page?: number;
    limit?: number;
  } = { page: 1, limit: 20 },
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.memberHistory(clubId ?? '', params),
    queryFn: () => clubService.listClubMembershipHistory(clubId!, params),
    enabled: isAuthenticated && Boolean(clubId) && enabled,
  });
}

export function useReceivedInvitations(
  params: {
    status?: ClubInvitationStatus;
    page?: number;
    limit?: number;
  } = { page: 1, limit: 20 },
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.receivedInvitations(params),
    queryFn: () => clubService.listReceivedInvitations(params),
    enabled: isAuthenticated,
  });
}

export function useSentInvitations(
  clubId: string | undefined,
  params: {
    status?: ClubInvitationStatus;
    page?: number;
    limit?: number;
  } = { page: 1, limit: 20 },
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.sentInvitations(clubId ?? '', params),
    queryFn: () => clubService.listSentInvitations(clubId!, params),
    enabled: isAuthenticated && Boolean(clubId) && enabled,
  });
}

export function useOwnJoinRequests(
  params: {
    status?: ClubJoinRequestStatus;
    page?: number;
    limit?: number;
  } = { page: 1, limit: 20 },
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.ownJoinRequests(params),
    queryFn: () => clubService.listOwnJoinRequests(params),
    enabled: isAuthenticated,
  });
}

export function useClubJoinRequests(
  clubId: string | undefined,
  params: {
    status?: ClubJoinRequestStatus;
    page?: number;
    limit?: number;
  } = { page: 1, limit: 20 },
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery({
    queryKey: clubKeys.clubJoinRequests(clubId ?? '', params),
    queryFn: () => clubService.listClubJoinRequests(clubId!, params),
    enabled: isAuthenticated && Boolean(clubId) && enabled,
  });
}

export function useCurrentManagerTransfer(
  clubId: string | undefined,
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return useQuery<ClubManagerTransferDetail | null, ApiServiceError | Error>({
    queryKey: clubKeys.currentTransfer(clubId ?? ''),
    queryFn: async () => {
      try {
        return await clubService.getCurrentManagerTransfer(clubId!);
      } catch (error: unknown) {
        if (error instanceof ApiServiceError && error.statusCode === 404) {
          return null;
        }
        throw error;
      }
    },
    enabled: isAuthenticated && Boolean(clubId) && enabled,
    retry: (failureCount, error) => {
      if (error instanceof ApiServiceError && error.statusCode === 404) {
        return false;
      }
      return failureCount < 1;
    },
  });
}

export function useSubmitManagerApplicationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: SubmitManagerApplicationRequest) =>
      clubService.submitManagerApplication(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.myApplications(),
      });
    },
  });
}

export function useCreateClubMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateClubRequest) => clubService.createClub(payload),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useUpdateClubMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateClubRequest) =>
      clubService.updateClub(clubId, payload),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useDeactivateClubMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => clubService.deactivateClub(clubId),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useInviteUserMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (username: string) => clubService.inviteUser(clubId, username),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.detail(clubId),
      });
    },
  });
}

export function useCancelInvitationMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      clubService.cancelInvitation(invitationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.detail(clubId),
      });
    },
  });
}

export function useAcceptInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      clubService.acceptInvitation(invitationId),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useDeclineInvitationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      clubService.declineInvitation(invitationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.receivedInvitations(),
      });
    },
  });
}

export function useSubmitJoinRequestMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => clubService.submitJoinRequest(clubId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.all,
      });
    },
  });
}

export function useCancelJoinRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) =>
      clubService.cancelJoinRequest(requestId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.all,
      });
    },
  });
}

export function useApproveJoinRequestMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) =>
      clubService.approveJoinRequest(clubId, requestId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: clubKeys.all });
      await queryClient.invalidateQueries({ queryKey: playerKeys.all });
    },
  });
}

export function useRejectJoinRequestMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) =>
      clubService.rejectJoinRequest(clubId, requestId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.detail(clubId),
      });
    },
  });
}

export function useLeaveClubMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (clubId: string) => clubService.leaveClub(clubId),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useRemoveClubMemberMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      userId,
      removalReason,
    }: {
      userId: string;
      removalReason?: string;
    }) => clubService.removeClubMember(clubId, userId, removalReason),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: clubKeys.all });
      await queryClient.invalidateQueries({ queryKey: playerKeys.all });
    },
  });
}

export function useInitiateManagerTransferMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (newManagerId: string) =>
      clubService.initiateManagerTransfer(clubId, newManagerId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.currentTransfer(clubId),
      });
    },
  });
}

export function useAcceptManagerTransferMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) =>
      clubService.acceptManagerTransfer(clubId, transferId),
    onSuccess: async () => {
      await syncAfterMembershipChange(queryClient);
    },
  });
}

export function useRejectManagerTransferMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) =>
      clubService.rejectManagerTransfer(clubId, transferId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.currentTransfer(clubId),
      });
    },
  });
}

export function useCancelManagerTransferMutation(clubId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) =>
      clubService.cancelManagerTransfer(clubId, transferId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: clubKeys.currentTransfer(clubId),
      });
    },
  });
}
