import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminManagerApplicationsService } from '../services/adminManagerApplications.service';
import { useAuthStore } from '../store/auth.store';
import type { AdminListManagerApplicationsParams } from '../types/club.types';

export const adminManagerAppKeys = {
  all: ['admin', 'manager-applications'] as const,
  lists: () => [...adminManagerAppKeys.all, 'list'] as const,
  list: (params: AdminListManagerApplicationsParams) =>
    [...adminManagerAppKeys.lists(), params] as const,
  details: () => [...adminManagerAppKeys.all, 'detail'] as const,
  detail: (applicationId: string) =>
    [...adminManagerAppKeys.details(), applicationId] as const,
};

export function useAdminManagerApplicationsList(
  params: AdminListManagerApplicationsParams,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const role = useAuthStore((state) => state.currentUser?.role);

  return useQuery({
    queryKey: adminManagerAppKeys.list(params),
    queryFn: () => adminManagerApplicationsService.listApplications(params),
    enabled: isAuthenticated && role === 'ADMIN',
  });
}

export function useAdminManagerApplicationDetail(
  applicationId: string | null,
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const role = useAuthStore((state) => state.currentUser?.role);

  return useQuery({
    queryKey: adminManagerAppKeys.detail(applicationId ?? ''),
    queryFn: () =>
      adminManagerApplicationsService.getApplicationDetail(applicationId!),
    enabled:
      isAuthenticated && role === 'ADMIN' && Boolean(applicationId) && enabled,
  });
}

export function useApproveManagerApplicationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (applicationId: string) =>
      adminManagerApplicationsService.approveApplication(applicationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminManagerAppKeys.all,
      });
    },
  });
}

export function useRejectManagerApplicationMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      applicationId,
      rejectionReason,
    }: {
      applicationId: string;
      rejectionReason: string;
    }) =>
      adminManagerApplicationsService.rejectApplication(
        applicationId,
        rejectionReason,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminManagerAppKeys.all,
      });
    },
  });
}
