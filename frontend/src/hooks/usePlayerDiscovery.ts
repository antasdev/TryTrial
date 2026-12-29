import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  PLAYER_DEFAULT_LIMIT,
  PLAYER_DEFAULT_PAGE,
  normalizeDiscoverPlayersParams,
} from '../schemas/player.schemas';
import { ApiServiceError } from '../services/api';
import { playerService } from '../services/player.service';
import { useAuthStore } from '../store/auth.store';
import type {
  DiscoverPlayersParams,
  DiscoverPlayersResult,
  PublicPlayerProfile,
} from '../types/player.types';
import { playerKeys } from './usePlayerProfile';

export const DEFAULT_DISCOVER_PLAYERS_PARAMS: DiscoverPlayersParams = {
  page: PLAYER_DEFAULT_PAGE,
  limit: PLAYER_DEFAULT_LIMIT,
};

export function useDiscoverPlayersQuery(
  params: DiscoverPlayersParams,
  enabled = true,
) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const normalized = normalizeDiscoverPlayersParams(params);

  return useQuery<DiscoverPlayersResult, ApiServiceError | Error>({
    queryKey: playerKeys.discover(normalized),
    queryFn: () => playerService.discoverPlayers(normalized),
    enabled: isAuthenticated && enabled,
    placeholderData: keepPreviousData,
  });
}

export function usePublicPlayerProfileQuery(userId?: string) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const trimmedUserId = userId?.trim() ?? '';

  return useQuery<PublicPlayerProfile, ApiServiceError | Error>({
    queryKey: playerKeys.publicProfile(trimmedUserId),
    queryFn: () => playerService.getPublicPlayerProfile(trimmedUserId),
    enabled: isAuthenticated && trimmedUserId.length > 0,
  });
}
