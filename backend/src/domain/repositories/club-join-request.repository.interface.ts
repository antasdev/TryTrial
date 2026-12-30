import type { ClubMembershipEntity } from "../entities/club.entity";
import type {
  ClubJoinRequestEntity,
  ClubJoinRequestQueueRecord,
  OwnClubJoinRequestRecord,
} from "../entities/club-lifecycle.entity";
import type { ClubJoinRequestStatus } from "../enums/club-join-request-status.enum";
import type { ClubPaginationMeta } from "./club.repository.interface";

export const CLUB_JOIN_REQUEST_REPOSITORY = Symbol(
  "CLUB_JOIN_REQUEST_REPOSITORY",
);

export interface ListOwnJoinRequestsFilter {
  userId: string;
  status?: ClubJoinRequestStatus;
  page: number;
  limit: number;
}

export interface ListOwnJoinRequestsPageResult {
  items: OwnClubJoinRequestRecord[];
  pagination: ClubPaginationMeta;
}

export interface ListClubJoinRequestsFilter {
  clubId: string;
  managerUserId: string;
  status: ClubJoinRequestStatus;
  page: number;
  limit: number;
}

export interface ListClubJoinRequestsPageResult {
  items: ClubJoinRequestQueueRecord[];
  pagination: ClubPaginationMeta;
}

export interface ApproveClubJoinRequestResult {
  joinRequest: ClubJoinRequestEntity;
  membership: ClubMembershipEntity;
}

export interface IClubJoinRequestRepository {
  submitJoinRequest(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity>;
  listOwnJoinRequests(
    filter: ListOwnJoinRequestsFilter,
  ): Promise<ListOwnJoinRequestsPageResult>;
  cancelJoinRequest(input: {
    requestId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity>;
  listClubJoinRequests(
    filter: ListClubJoinRequestsFilter,
  ): Promise<ListClubJoinRequestsPageResult>;
  approveJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ApproveClubJoinRequestResult>;
  rejectJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ClubJoinRequestEntity>;
}
