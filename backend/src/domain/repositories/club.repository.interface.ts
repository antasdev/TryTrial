import type {
  ClubDetailRecord,
  ClubEntity,
  ClubMembershipEntity,
  ClubSummaryRecord,
} from "../entities/club.entity";
import type { KeralaDistrict } from "../enums/kerala-district.enum";

export const CLUB_REPOSITORY = Symbol("CLUB_REPOSITORY");

export interface CreateClubAtomicInput {
  userId: string;
  applicationId: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  location: string;
  district: KeralaDistrict;
  contactEmail: string | null;
  contactPhone: string | null;
}

export interface CreateClubAtomicResult {
  club: ClubEntity;
  membership: ClubMembershipEntity;
}

export type ClubSortField = "name" | "createdAt";
export type ClubSortOrder = "asc" | "desc";

export interface DiscoverClubsFilter {
  q?: string;
  district?: KeralaDistrict;
  page: number;
  limit: number;
  sortBy: ClubSortField;
  sortOrder: ClubSortOrder;
}

export interface ClubPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface DiscoverClubsPageResult {
  items: ClubSummaryRecord[];
  pagination: ClubPaginationMeta;
}

export interface UpdateClubOperationalFieldsInput {
  clubId: string;
  userId: string;
  description?: string | null;
  location?: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
}

export interface UpdateClubOperationalFieldsResult {
  detail: ClubDetailRecord;
  previousLogoUrl: string | null;
  previousCoverImageUrl: string | null;
}

export interface DeactivateClubResult {
  clubId: string;
  status: "INACTIVE";
  managerMembershipStatus: "LEFT";
  cancelledInvitationsCount: number;
  cancelledJoinRequestsCount: number;
  cancelledManagerTransfersCount: number;
  nameDistrictReserved: true;
}

export interface IClubRepository {
  assertCanCreateClub(userId: string, applicationId: string): Promise<void>;
  assertActiveManagerOfActiveClub(
    clubId: string,
    userId: string,
  ): Promise<void>;
  createClubAtomic(
    input: CreateClubAtomicInput,
  ): Promise<CreateClubAtomicResult>;
  listActiveClubs(filter: DiscoverClubsFilter): Promise<DiscoverClubsPageResult>;
  findClubDetailById(clubId: string): Promise<ClubDetailRecord | null>;
  updateClubOperationalFields(
    input: UpdateClubOperationalFieldsInput,
  ): Promise<UpdateClubOperationalFieldsResult>;
  deactivateClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<DeactivateClubResult>;
}
