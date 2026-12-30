import type {
  PlayerDiscoverySummaryEntity,
  PlayerPositionEntity,
  PlayerProfileEntity,
  PlayerSkillEntity,
  PositionCatalogItem,
  PublicPlayerProfileEntity,
  SkillCatalogItem,
} from "../entities/player-profile.entity";
import type { KeralaDistrict } from "../enums/kerala-district.enum";

export const PLAYER_PROFILE_REPOSITORY = Symbol("PLAYER_PROFILE_REPOSITORY");

export interface CreatePlayerProfilePositionInput {
  positionId: string;
  isPrimary: boolean;
}

export interface CreatePlayerProfileInput {
  userId: string;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  isDiscoverable: boolean;
  positions: CreatePlayerProfilePositionInput[];
  skillIds: string[];
}

export interface UpdateOwnPlayerProfileInput {
  experienceYears?: number | null;
  district?: KeralaDistrict | null;
  isDiscoverable?: boolean;
}

export interface AddPlayerPositionInput {
  userId: string;
  positionId: string;
  isPrimary: boolean;
}

export interface RemovePlayerPositionInput {
  userId: string;
  positionId: string;
}

export interface AddPlayerSkillInput {
  userId: string;
  skillId: string;
}

export interface RemovePlayerSkillInput {
  userId: string;
  skillId: string;
}

export interface FindPublicPlayerProfileInput {
  requesterUserId: string;
  targetUserId: string;
}

export interface DiscoverPlayersFilter {
  requesterUserId: string;
  q?: string;
  positionIds?: string[];
  skillIds?: string[];
  minExperience?: number;
  maxExperience?: number;
  district?: KeralaDistrict;
  clubId?: string;
  page: number;
  limit: number;
}

export interface DiscoverPlayersPageResult {
  items: PlayerDiscoverySummaryEntity[];
  totalItems: number;
}

export interface IPlayerProfileRepository {
  createProfile(input: CreatePlayerProfileInput): Promise<PlayerProfileEntity>;
  findOwnProfileByUserId(userId: string): Promise<PlayerProfileEntity | null>;
  findPublicPlayerProfile(
    input: FindPublicPlayerProfileInput,
  ): Promise<PublicPlayerProfileEntity | null>;
  discoverPlayers(
    filter: DiscoverPlayersFilter,
  ): Promise<DiscoverPlayersPageResult>;
  updateOwnProfileByUserId(
    userId: string,
    input: UpdateOwnPlayerProfileInput,
  ): Promise<PlayerProfileEntity | null>;
  updateVisibilityByUserId(
    userId: string,
    isDiscoverable: boolean,
  ): Promise<{ isDiscoverable: boolean } | null>;
  listPositionsCatalog(): Promise<PositionCatalogItem[]>;
  addOwnPosition(
    input: AddPlayerPositionInput,
  ): Promise<PlayerPositionEntity[]>;
  removeOwnPosition(
    input: RemovePlayerPositionInput,
  ): Promise<PlayerPositionEntity[]>;
  listSkillsCatalog(): Promise<SkillCatalogItem[]>;
  addOwnSkill(input: AddPlayerSkillInput): Promise<PlayerSkillEntity[]>;
  removeOwnSkill(input: RemovePlayerSkillInput): Promise<PlayerSkillEntity[]>;
}
