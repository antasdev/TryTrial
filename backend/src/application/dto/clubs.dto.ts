import type { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import type { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import type { ClubStatus } from "../../domain/enums/club-status.enum";
import type { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import type {
  ClubPaginationMeta,
  ClubSortField,
  ClubSortOrder,
  DeactivateClubResult,
} from "../../domain/repositories/club.repository.interface";

export interface CreateClubCommand {
  userId: string;
  applicationId: string;
  name: string;
  description?: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoKey?: string;
  logoUploadToken?: string;
  coverImageKey?: string;
  coverImageUploadToken?: string;
}

export interface ClubMembershipSummaryView {
  id: string;
  clubId: string;
  userId: string;
  role: ClubMembershipRole;
  status: ClubMembershipStatus;
  joinedAt: string;
}

export interface ClubSummaryView {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  status: ClubStatus;
  activeMemberCount: number;
  createdAt: string;
}

export interface ClubManagerPublicView {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
}

export interface ClubDetailView {
  id: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail: string | null;
  contactPhone: string | null;
  status: ClubStatus;
  activeMemberCount: number;
  manager: ClubManagerPublicView | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateClubResult {
  club: ClubDetailView;
  membership: ClubMembershipSummaryView;
}

export interface DiscoverClubsQuery {
  q?: string;
  district?: KeralaDistrict;
  page: number;
  limit: number;
  sortBy: ClubSortField;
  sortOrder: ClubSortOrder;
}

export interface DiscoverClubsResult {
  items: ClubSummaryView[];
  pagination: ClubPaginationMeta;
}

export interface UpdateClubCommand {
  clubId: string;
  userId: string;
  description?: string | null;
  location?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoKey?: string | null;
  logoUploadToken?: string;
  coverImageKey?: string | null;
  coverImageUploadToken?: string;
}

export interface DeactivateClubCommand {
  clubId: string;
  userId: string;
}

export type DeactivateClubResponse = DeactivateClubResult;
