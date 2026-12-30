import type { ClubMembershipEntity } from "../entities/club.entity";
import type {
  ClubInvitationEntity,
  ReceivedClubInvitationRecord,
  SentClubInvitationRecord,
} from "../entities/club-lifecycle.entity";
import type { ClubInvitationStatus } from "../enums/club-invitation-status.enum";
import type { ClubPaginationMeta } from "./club.repository.interface";

export const CLUB_INVITATION_REPOSITORY = Symbol("CLUB_INVITATION_REPOSITORY");

export interface CreateClubInvitationInput {
  clubId: string;
  managerUserId: string;
  invitedUserId: string;
}

export interface ListReceivedInvitationsFilter {
  userId: string;
  status?: ClubInvitationStatus;
  page: number;
  limit: number;
}

export interface ListReceivedInvitationsPageResult {
  items: ReceivedClubInvitationRecord[];
  pagination: ClubPaginationMeta;
}

export interface ListSentInvitationsFilter {
  clubId: string;
  managerUserId: string;
  status?: ClubInvitationStatus;
  page: number;
  limit: number;
}

export interface ListSentInvitationsPageResult {
  items: SentClubInvitationRecord[];
  pagination: ClubPaginationMeta;
}

export interface AcceptClubInvitationResult {
  invitation: ClubInvitationEntity;
  membership: ClubMembershipEntity;
}

export interface IClubInvitationRepository {
  resolveUserIdByUsername(username: string): Promise<string | null>;
  createInvitation(
    input: CreateClubInvitationInput,
  ): Promise<ClubInvitationEntity>;
  listReceivedInvitations(
    filter: ListReceivedInvitationsFilter,
  ): Promise<ListReceivedInvitationsPageResult>;
  listSentInvitations(
    filter: ListSentInvitationsFilter,
  ): Promise<ListSentInvitationsPageResult>;
  acceptInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<AcceptClubInvitationResult>;
  declineInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<ClubInvitationEntity>;
  cancelInvitation(input: {
    invitationId: string;
    managerUserId: string;
  }): Promise<ClubInvitationEntity>;
}
