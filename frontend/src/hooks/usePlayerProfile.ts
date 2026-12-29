import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { extractValidationDetails } from '../schemas/auth.schemas';
import { normalizeDiscoverPlayersParams } from '../schemas/player.schemas';
import { ApiServiceError } from '../services/api';
import { playerService } from '../services/player.service';
import { useAuthStore } from '../store/auth.store';
import type {
  AddPlayerPositionRequest,
  AddPlayerSkillRequest,
  CreatePlayerProfileRequest,
  DiscoverPlayersParams,
  OwnPlayerProfile,
  PlayerPosition,
  PlayerSkill,
  PlayerVisibilityResult,
  PositionCatalogItem,
  SkillCatalogItem,
  UpdateOwnPlayerProfileRequest,
  UpdatePlayerVisibilityRequest,
} from '../types/player.types';

const CATALOG_STALE_TIME_MS = 5 * 60_000;

export const playerKeys = {
  all: ['players'] as const,
  ownProfile: () => [...playerKeys.all, 'profile', 'me'] as const,
  positionsCatalog: () => [...playerKeys.all, 'catalog', 'positions'] as const,
  skillsCatalog: () => [...playerKeys.all, 'catalog', 'skills'] as const,
  discoverLists: () => [...playerKeys.all, 'discover'] as const,
  discover: (params: DiscoverPlayersParams) =>
    [...playerKeys.discoverLists(), normalizeDiscoverPlayersParams(params)] as const,
  publicProfiles: () => [...playerKeys.all, 'public'] as const,
  publicProfile: (userId: string) =>
    [...playerKeys.publicProfiles(), userId] as const,
};

export function mapPlayerErrorMessage(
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
    if (error.message && error.message.trim().length > 0) {
      return error.message;
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return fallbackMessage;
}

export function mapPlayerFieldErrors(
  error: unknown,
): Partial<Record<string, string>> {
  if (!(error instanceof ApiServiceError)) {
    return {};
  }

  const issues = extractValidationDetails(error.details);
  const mapped: Partial<Record<string, string>> = {};
  for (const issue of issues) {
    if (!mapped[issue.field]) {
      mapped[issue.field] = issue.message;
    }
  }
  return mapped;
}

export interface UseOwnPlayerProfileResult {
  playerProfile: OwnPlayerProfile | null;
  isPlayerProfileNotFound: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiServiceError | Error | null;
  refetch: () => Promise<unknown>;
}

/**
 * Fetches GET /api/v1/players/profile/me as the source of truth for whether the
 * authenticated user has a PlayerProfile. Treats 404 PLAYER_PROFILE_NOT_FOUND
 * as a clean empty state (`null`) rather than a query error.
 */
export function useOwnPlayerProfile(): UseOwnPlayerProfileResult {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const query = useQuery<OwnPlayerProfile | null, ApiServiceError | Error>({
    queryKey: playerKeys.ownProfile(),
    queryFn: async () => {
      try {
        return await playerService.getMyPlayerProfile();
      } catch (error: unknown) {
        if (
          error instanceof ApiServiceError &&
          error.code === 'PLAYER_PROFILE_NOT_FOUND'
        ) {
          return null;
        }
        throw error;
      }
    },
    enabled: isAuthenticated,
  });

  const playerProfile = query.data ?? null;
  const isPlayerProfileNotFound =
    query.isSuccess && query.data === null;

  return {
    playerProfile,
    isPlayerProfileNotFound,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error ?? null,
    refetch: () => query.refetch(),
  };
}

export function usePositionsCatalogQuery(enabled = true) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  return useQuery<PositionCatalogItem[], ApiServiceError | Error>({
    queryKey: playerKeys.positionsCatalog(),
    queryFn: () => playerService.getPositions(),
    enabled: isAuthenticated && enabled,
    staleTime: CATALOG_STALE_TIME_MS,
  });
}

export function useSkillsCatalogQuery(enabled = true) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  return useQuery<SkillCatalogItem[], ApiServiceError | Error>({
    queryKey: playerKeys.skillsCatalog(),
    queryFn: () => playerService.getSkills(),
    enabled: isAuthenticated && enabled,
    staleTime: CATALOG_STALE_TIME_MS,
  });
}

export function useCreatePlayerProfileMutation() {
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);

  const mutation = useMutation<
    OwnPlayerProfile,
    ApiServiceError | Error,
    CreatePlayerProfileRequest
  >({
    mutationFn: (payload) => playerService.createPlayerProfile(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<OwnPlayerProfile | null>(
        playerKeys.ownProfile(),
        created,
      );
      void queryClient.invalidateQueries({
        queryKey: playerKeys.discoverLists(),
      });
    },
  });

  const createProfile = async (
    payload: CreatePlayerProfileRequest,
  ): Promise<OwnPlayerProfile | null> => {
    if (inFlightRef.current || mutation.isPending) {
      return null;
    }
    inFlightRef.current = true;
    try {
      return await mutation.mutateAsync(payload);
    } finally {
      inFlightRef.current = false;
    }
  };

  return {
    createProfile,
    isPending: mutation.isPending,
    error: mutation.error ?? null,
    reset: mutation.reset,
  };
}

export function useUpdateOwnPlayerProfileMutation() {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((state) => state.currentUser?.id);
  const inFlightRef = useRef(false);

  const mutation = useMutation<
    OwnPlayerProfile,
    ApiServiceError | Error,
    UpdateOwnPlayerProfileRequest
  >({
    mutationFn: (payload) => playerService.updateMyPlayerProfile(payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<OwnPlayerProfile | null>(
        playerKeys.ownProfile(),
        updated,
      );
      void queryClient.invalidateQueries({
        queryKey: playerKeys.discoverLists(),
      });
      if (currentUserId) {
        void queryClient.invalidateQueries({
          queryKey: playerKeys.publicProfile(currentUserId),
        });
      }
    },
  });

  const updateProfile = async (
    payload: UpdateOwnPlayerProfileRequest,
  ): Promise<OwnPlayerProfile | null> => {
    if (inFlightRef.current || mutation.isPending) {
      return null;
    }
    inFlightRef.current = true;
    try {
      return await mutation.mutateAsync(payload);
    } finally {
      inFlightRef.current = false;
    }
  };

  return {
    updateProfile,
    isPending: mutation.isPending,
    error: mutation.error ?? null,
    reset: mutation.reset,
  };
}

export function useUpdatePlayerVisibilityMutation() {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((state) => state.currentUser?.id);
  const inFlightRef = useRef(false);

  const mutation = useMutation<
    PlayerVisibilityResult,
    ApiServiceError | Error,
    UpdatePlayerVisibilityRequest
  >({
    mutationFn: (payload) => playerService.updatePlayerVisibility(payload),
    onSuccess: (result) => {
      queryClient.setQueryData<OwnPlayerProfile | null>(
        playerKeys.ownProfile(),
        (prev) =>
          prev
            ? {
                ...prev,
                isDiscoverable: result.isDiscoverable,
              }
            : prev,
      );
      void queryClient.invalidateQueries({
        queryKey: playerKeys.discoverLists(),
      });
      if (currentUserId) {
        void queryClient.invalidateQueries({
          queryKey: playerKeys.publicProfile(currentUserId),
        });
      }
    },
  });

  const updateVisibility = async (
    payload: UpdatePlayerVisibilityRequest,
  ): Promise<PlayerVisibilityResult | null> => {
    if (inFlightRef.current || mutation.isPending) {
      return null;
    }
    inFlightRef.current = true;
    try {
      return await mutation.mutateAsync(payload);
    } finally {
      inFlightRef.current = false;
    }
  };

  return {
    updateVisibility,
    isPending: mutation.isPending,
    error: mutation.error ?? null,
    reset: mutation.reset,
  };
}

export function usePlayerPositionMutations() {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((state) => state.currentUser?.id);

  const syncPositionsCache = (nextPositions: PlayerPosition[]): void => {
    const existing = queryClient.getQueryData<OwnPlayerProfile | null>(
      playerKeys.ownProfile(),
    );
    if (existing) {
      queryClient.setQueryData<OwnPlayerProfile>(playerKeys.ownProfile(), {
        ...existing,
        positions: nextPositions,
      });
    } else {
      void queryClient.invalidateQueries({
        queryKey: playerKeys.ownProfile(),
      });
    }

    void queryClient.invalidateQueries({
      queryKey: playerKeys.discoverLists(),
    });
    if (currentUserId) {
      void queryClient.invalidateQueries({
        queryKey: playerKeys.publicProfile(currentUserId),
      });
    }
  };

  const addMutation = useMutation<
    PlayerPosition[],
    ApiServiceError | Error,
    AddPlayerPositionRequest
  >({
    mutationFn: (payload) => playerService.addMyPosition(payload),
    onSuccess: (nextPositions) => {
      syncPositionsCache(nextPositions);
    },
  });

  const removeMutation = useMutation<
    PlayerPosition[],
    ApiServiceError | Error,
    string
  >({
    mutationFn: (positionId) => playerService.removeMyPosition(positionId),
    onSuccess: (nextPositions) => {
      syncPositionsCache(nextPositions);
    },
  });

  return {
    addPosition: addMutation.mutateAsync,
    removePosition: removeMutation.mutateAsync,
    isAdding: addMutation.isPending,
    isRemoving: removeMutation.isPending,
    addError: addMutation.error ?? null,
    removeError: removeMutation.error ?? null,
    resetAddError: addMutation.reset,
    resetRemoveError: removeMutation.reset,
  };
}

export function usePlayerSkillMutations() {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((state) => state.currentUser?.id);

  const syncSkillsCache = (nextSkills: PlayerSkill[]): void => {
    const existing = queryClient.getQueryData<OwnPlayerProfile | null>(
      playerKeys.ownProfile(),
    );
    if (existing) {
      queryClient.setQueryData<OwnPlayerProfile>(playerKeys.ownProfile(), {
        ...existing,
        skills: nextSkills,
      });
    } else {
      void queryClient.invalidateQueries({
        queryKey: playerKeys.ownProfile(),
      });
    }

    void queryClient.invalidateQueries({
      queryKey: playerKeys.discoverLists(),
    });
    if (currentUserId) {
      void queryClient.invalidateQueries({
        queryKey: playerKeys.publicProfile(currentUserId),
      });
    }
  };

  const addMutation = useMutation<
    PlayerSkill[],
    ApiServiceError | Error,
    AddPlayerSkillRequest
  >({
    mutationFn: (payload) => playerService.addMySkill(payload),
    onSuccess: (nextSkills) => {
      syncSkillsCache(nextSkills);
    },
  });

  const removeMutation = useMutation<
    PlayerSkill[],
    ApiServiceError | Error,
    string
  >({
    mutationFn: (skillId) => playerService.removeMySkill(skillId),
    onSuccess: (nextSkills) => {
      syncSkillsCache(nextSkills);
    },
  });

  return {
    addSkill: addMutation.mutateAsync,
    removeSkill: removeMutation.mutateAsync,
    isAdding: addMutation.isPending,
    isRemoving: removeMutation.isPending,
    addError: addMutation.error ?? null,
    removeError: removeMutation.error ?? null,
    resetAddError: addMutation.reset,
    resetRemoveError: removeMutation.reset,
  };
}
