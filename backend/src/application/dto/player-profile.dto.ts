import type { KeralaDistrict } from "../../domain/enums/kerala-district.enum";

export interface CreatePlayerProfilePositionCommand {
  positionId: string;
  isPrimary?: boolean;
}

export interface CreatePlayerProfileCommand {
  userId: string;
  experienceYears?: number | null;
  district?: KeralaDistrict | null;
  isDiscoverable?: boolean;
  positions?: CreatePlayerProfilePositionCommand[];
  skillIds?: string[];
}

export interface GetOwnPlayerProfileCommand {
  userId: string;
}

export interface UpdateOwnPlayerProfileCommand {
  userId: string;
  experienceYears?: number | null;
  district?: KeralaDistrict | null;
  isDiscoverable?: boolean;
}

export interface UpdatePlayerVisibilityCommand {
  userId: string;
  isDiscoverable: boolean;
}

export interface UpdatePlayerVisibilityResult {
  isDiscoverable: boolean;
}

export interface AddPlayerPositionCommand {
  userId: string;
  positionId: string;
  isPrimary?: boolean;
}

export interface RemovePlayerPositionCommand {
  userId: string;
  positionId: string;
}

export interface AddPlayerSkillCommand {
  userId: string;
  skillId: string;
}

export interface RemovePlayerSkillCommand {
  userId: string;
  skillId: string;
}

export interface GetPublicPlayerProfileCommand {
  requesterUserId: string;
  targetUserId: string;
}

export interface DiscoverPlayersCommand {
  requesterUserId: string;
  q?: string;
  positions?: string[];
  skills?: string[];
  minExperience?: number;
  maxExperience?: number;
  district?: KeralaDistrict;
  clubId?: string;
  page?: number;
  limit?: number;
}

export interface PlayerDiscoveryPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}
