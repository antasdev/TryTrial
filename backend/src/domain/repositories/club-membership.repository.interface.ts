import type { ClubMembershipEntity } from "../entities/club.entity";
import type {
  ClubActiveMemberRecord,
  ClubMembershipHistoryRecord,
  OwnActiveMembershipRecord,
  OwnMembershipHistoryRecord,
} from "../entities/club-lifecycle.entity";
import type { ClubMembershipRole } from "../enums/club-membership-role.enum";
import type { ClubMembershipStatus } from "../enums/club-membership-status.enum";
import type { ClubPaginationMeta } from "./club.repository.interface";

export const CLUB_MEMBERSHIP_REPOSITORY = Symbol("CLUB_MEMBERSHIP_REPOSITORY");

export interface ListClubActiveMembersFilter {
  clubId: string;
  role?: ClubMembershipRole;
  page: number;
  limit: number;
}

export interface ListClubActiveMembersPageResult {
  items: ClubActiveMemberRecord[];
  pagination: ClubPaginationMeta;
}

export interface ListOwnMembershipHistoryFilter {
  userId: string;
  page: number;
  limit: number;
}

export interface ListOwnMembershipHistoryPageResult {
  items: OwnMembershipHistoryRecord[];
  pagination: ClubPaginationMeta;
}

export interface ListClubMembershipHistoryFilter {
  clubId: string;
  managerUserId: string;
  status?: ClubMembershipStatus;
  page: number;
  limit: number;
}

export interface ListClubMembershipHistoryPageResult {
  items: ClubMembershipHistoryRecord[];
  pagination: ClubPaginationMeta;
}

export interface IClubMembershipRepository {
  listActiveClubMembers(
    filter: ListClubActiveMembersFilter,
  ): Promise<ListClubActiveMembersPageResult>;
  findOwnActiveMembership(
    userId: string,
  ): Promise<OwnActiveMembershipRecord | null>;
  listOwnMembershipHistory(
    filter: ListOwnMembershipHistoryFilter,
  ): Promise<ListOwnMembershipHistoryPageResult>;
  listClubMembershipHistory(
    filter: ListClubMembershipHistoryFilter,
  ): Promise<ListClubMembershipHistoryPageResult>;
  leaveClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubMembershipEntity>;
  removeClubMemberAtomic(input: {
    clubId: string;
    managerUserId: string;
    targetUserId: string;
    removalReason?: string;
  }): Promise<ClubMembershipEntity>;
}
