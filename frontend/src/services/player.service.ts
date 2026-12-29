import { buildDiscoverPlayersQueryObject } from '../schemas/player.schemas';
import type { ApiSuccessEnvelope } from '../types/auth.types';
import type {
  AddPlayerPositionRequest,
  AddPlayerSkillRequest,
  CreatePlayerProfileRequest,
  DiscoverPlayersParams,
  DiscoverPlayersResult,
  OwnPlayerProfile,
  PlayerDiscoveryItem,
  PlayerPaginatedApiSuccessEnvelope,
  PlayerPosition,
  PlayerSkill,
  PlayerVisibilityResult,
  PositionCatalogItem,
  PublicPlayerProfile,
  SkillCatalogItem,
  UpdateOwnPlayerProfileRequest,
  UpdatePlayerVisibilityRequest,
} from '../types/player.types';
import { apiClient, normalizeApiError } from './api';

export const playerService = {
  async getMyPlayerProfile(): Promise<OwnPlayerProfile> {
    try {
      const response = await apiClient.get<ApiSuccessEnvelope<OwnPlayerProfile>>(
        '/players/profile/me',
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async createPlayerProfile(
    payload: CreatePlayerProfileRequest,
  ): Promise<OwnPlayerProfile> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<OwnPlayerProfile>
      >('/players/profile', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async updateMyPlayerProfile(
    payload: UpdateOwnPlayerProfileRequest,
  ): Promise<OwnPlayerProfile> {
    try {
      const response = await apiClient.patch<
        ApiSuccessEnvelope<OwnPlayerProfile>
      >('/players/profile/me', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async updatePlayerVisibility(
    payload: UpdatePlayerVisibilityRequest,
  ): Promise<PlayerVisibilityResult> {
    try {
      const response = await apiClient.patch<
        ApiSuccessEnvelope<PlayerVisibilityResult>
      >('/players/profile/me/visibility', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getPositions(): Promise<PositionCatalogItem[]> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<PositionCatalogItem[]>
      >('/players/positions');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async addMyPosition(
    payload: AddPlayerPositionRequest,
  ): Promise<PlayerPosition[]> {
    try {
      const response = await apiClient.post<
        ApiSuccessEnvelope<PlayerPosition[]>
      >('/players/profile/me/positions', payload);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async removeMyPosition(positionId: string): Promise<PlayerPosition[]> {
    try {
      const response = await apiClient.delete<
        ApiSuccessEnvelope<PlayerPosition[]>
      >(`/players/profile/me/positions/${encodeURIComponent(positionId)}`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getSkills(): Promise<SkillCatalogItem[]> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<SkillCatalogItem[]>
      >('/players/skills');
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async addMySkill(payload: AddPlayerSkillRequest): Promise<PlayerSkill[]> {
    try {
      const response = await apiClient.post<ApiSuccessEnvelope<PlayerSkill[]>>(
        '/players/profile/me/skills',
        payload,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async removeMySkill(skillId: string): Promise<PlayerSkill[]> {
    try {
      const response = await apiClient.delete<ApiSuccessEnvelope<PlayerSkill[]>>(
        `/players/profile/me/skills/${encodeURIComponent(skillId)}`,
      );
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async discoverPlayers(
    params: DiscoverPlayersParams,
  ): Promise<DiscoverPlayersResult> {
    try {
      const response = await apiClient.get<
        PlayerPaginatedApiSuccessEnvelope<PlayerDiscoveryItem[]>
      >('/players/discover', {
        params: buildDiscoverPlayersQueryObject(params),
      });

      return {
        items: response.data.data,
        pagination: response.data.pagination,
      };
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },

  async getPublicPlayerProfile(userId: string): Promise<PublicPlayerProfile> {
    try {
      const response = await apiClient.get<
        ApiSuccessEnvelope<PublicPlayerProfile>
      >(`/players/${encodeURIComponent(userId)}/profile`);
      return response.data.data;
    } catch (error: unknown) {
      throw normalizeApiError(error);
    }
  },
};
