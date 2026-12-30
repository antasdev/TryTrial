import type { ApiMeta, ClubMembershipRole } from './auth.types';

export interface PlayerCurrentClub {
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: string;
}

export const KERALA_DISTRICTS = [
  'Kasaragod',
  'Kannur',
  'Wayanad',
  'Kozhikode',
  'Malappuram',
  'Palakkad',
  'Thrissur',
  'Ernakulam',
  'Idukki',
  'Kottayam',
  'Alappuzha',
  'Pathanamthitta',
  'Kollam',
  'Thiruvananthapuram',
] as const;

export type KeralaDistrict = (typeof KERALA_DISTRICTS)[number];

/** Exact playing position entry returned on PlayerProfile and Public/Discovery payloads */
export interface PlayerPosition {
  id: string;
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

/** Exact skill entry returned on PlayerProfile and Public/Discovery payloads */
export interface PlayerSkill {
  id: string;
  skillId: string;
  name: string;
}

/** Exact catalog item returned by GET /api/v1/players/positions */
export interface PositionCatalogItem {
  id: string;
  name: string;
  code: string;
}

/** Exact catalog item returned by GET /api/v1/players/skills */
export interface SkillCatalogItem {
  id: string;
  name: string;
}

/** Exact own profile payload returned by POST /players/profile, GET /players/profile/me, PATCH /players/profile/me */
export interface OwnPlayerProfile {
  id: string;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  isDiscoverable: boolean;
  positions: PlayerPosition[];
  skills: PlayerSkill[];
  currentClub: PlayerCurrentClub | null;
  createdAt: string;
  updatedAt: string;
}

/** Exact response payload returned by GET /api/v1/players/:userId/profile */
export interface PublicPlayerProfile {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPosition[];
  skills: PlayerSkill[];
  currentClub: PlayerCurrentClub | null;
  isDiscoverable: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Exact item returned inside GET /api/v1/players/discover data[] */
export interface PlayerDiscoveryItem {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPosition[];
  skills: PlayerSkill[];
  currentClub: PlayerCurrentClub | null;
}

/** Exact pagination metadata returned by GET /api/v1/players/discover */
export interface PlayerPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PlayerPaginatedApiSuccessEnvelope<T> {
  success: true;
  data: T;
  pagination: PlayerPaginationMeta;
  meta: ApiMeta;
}

export interface CreatePlayerProfilePositionItem {
  positionId: string;
  isPrimary?: boolean;
}

/** Exact request body accepted by POST /api/v1/players/profile */
export interface CreatePlayerProfileRequest {
  experienceYears?: number | null;
  district?: KeralaDistrict | null;
  isDiscoverable?: boolean;
  positions?: CreatePlayerProfilePositionItem[];
  skillIds?: string[];
}

/** Exact request body accepted by PATCH /api/v1/players/profile/me */
export interface UpdateOwnPlayerProfileRequest {
  experienceYears?: number | null;
  district?: KeralaDistrict | null;
  isDiscoverable?: boolean;
}

/** Exact request body accepted by PATCH /api/v1/players/profile/me/visibility */
export interface UpdatePlayerVisibilityRequest {
  isDiscoverable: boolean;
}

/** Exact response data returned by PATCH /api/v1/players/profile/me/visibility */
export interface PlayerVisibilityResult {
  isDiscoverable: boolean;
}

/** Exact request body accepted by POST /api/v1/players/profile/me/positions */
export interface AddPlayerPositionRequest {
  positionId: string;
  isPrimary?: boolean;
}

/** Exact request body accepted by POST /api/v1/players/profile/me/skills */
export interface AddPlayerSkillRequest {
  skillId: string;
}

export interface DiscoverPlayersParams {
  q?: string;
  positions?: string[];
  skills?: string[];
  minExperience?: number;
  maxExperience?: number;
  district?: KeralaDistrict | '';
  clubId?: string;
  page: number;
  limit: number;
}

export interface DiscoverPlayersResult {
  items: PlayerDiscoveryItem[];
  pagination: PlayerPaginationMeta;
}

/** React Hook Form values for creating a PlayerProfile */
export interface CreatePlayerProfileFormValues {
  experienceYears: string;
  district: KeralaDistrict | '';
  isDiscoverable: boolean;
  selectedPositionIds: string[];
  primaryPositionId: string;
  selectedSkillIds: string[];
}

/** React Hook Form values for editing an existing PlayerProfile */
export interface EditPlayerProfileFormValues {
  experienceYears: string;
  district: KeralaDistrict | '';
}
