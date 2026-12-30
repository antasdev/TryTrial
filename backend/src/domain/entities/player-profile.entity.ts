import type { ClubMembershipRole } from "../enums/club-membership-role.enum";
import type { KeralaDistrict } from "../enums/kerala-district.enum";

export interface PlayerCurrentClubSummary {
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: Date;
}

export interface PositionCatalogItem {
  id: string;
  name: string;
  code: string;
}

export interface SkillCatalogItem {
  id: string;
  name: string;
}

export interface PlayerPositionEntity {
  id: string;
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

export interface PlayerSkillEntity {
  id: string;
  skillId: string;
  name: string;
}

export interface PlayerProfileEntity {
  id: string;
  userId: string;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  isDiscoverable: boolean;
  positions: PlayerPositionEntity[];
  skills: PlayerSkillEntity[];
  currentClub?: PlayerCurrentClubSummary | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicPlayerProfileEntity {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPositionEntity[];
  skills: PlayerSkillEntity[];
  currentClub?: PlayerCurrentClubSummary | null;
  isDiscoverable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PlayerDiscoverySummaryEntity {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPositionEntity[];
  skills: PlayerSkillEntity[];
  currentClub?: PlayerCurrentClubSummary | null;
}
