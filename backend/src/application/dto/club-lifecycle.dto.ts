import type { ClubInvitationStatus } from "../../domain/enums/club-invitation-status.enum";
import type { ClubJoinRequestStatus } from "../../domain/enums/club-join-request-status.enum";
import type { ClubManagerTransferStatus } from "../../domain/enums/club-manager-transfer-status.enum";
import type { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import type { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import type { ClubStatus } from "../../domain/enums/club-status.enum";
import type { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import type { ClubPaginationMeta } from "../../domain/repositories/club.repository.interface";

export interface ClubPublicRefView {
  id: string;
  name: string;
  district: KeralaDistrict;
  logoUrl: string | null;
  status: ClubStatus;
}

export interface ClubUserPublicRefView {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
}

export interface ClubInvitationView {
  id: string;
  clubId: string;
  invitedUserId: string;
  invitedBy: string;
  status: ClubInvitationStatus;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReceivedClubInvitationView extends ClubInvitationView {
  club: ClubPublicRefView;
  inviter: ClubUserPublicRefView;
}

export interface SentClubInvitationView extends ClubInvitationView {
  invitedUser: ClubUserPublicRefView;
}

export interface ClubMembershipView {
  id: string;
  clubId: string;
  userId: string;
  role: ClubMembershipRole;
  status: ClubMembershipStatus;
  joinedAt: string;
  leftAt: string | null;
  removedBy: string | null;
  removalReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AcceptClubInvitationView {
  invitation: ClubInvitationView;
  membership: ClubMembershipView;
}

export interface ClubJoinRequestView {
  id: string;
  clubId: string;
  userId: string;
  status: ClubJoinRequestStatus;
  reviewedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
  eligibleToRequestAt: string | null;
}

export interface OwnClubJoinRequestView extends ClubJoinRequestView {
  club: ClubPublicRefView;
}

export interface ClubJoinRequestQueueItemView extends ClubJoinRequestView {
  applicant: ClubUserPublicRefView;
}

export interface ApproveClubJoinRequestView {
  joinRequest: ClubJoinRequestView;
  membership: ClubMembershipView;
}

export interface ClubMemberPositionView {
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

export interface ClubActiveMemberView {
  membershipId: string;
  userId: string;
  role: ClubMembershipRole;
  joinedAt: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
  positions: ClubMemberPositionView[];
}

export interface OwnActiveMembershipView {
  membership: ClubMembershipView;
  club: ClubPublicRefView;
}

export interface OwnMembershipHistoryItemView {
  membership: ClubMembershipView;
  club: ClubPublicRefView;
}

export interface ClubMembershipHistoryItemView {
  membership: ClubMembershipView;
  member: ClubUserPublicRefView;
}

export interface ClubManagerTransferView {
  id: string;
  clubId: string;
  currentManagerId: string;
  newManagerId: string;
  status: ClubManagerTransferStatus;
  requestedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  completedAt: string | null;
}

export interface ClubManagerTransferDetailView extends ClubManagerTransferView {
  club: ClubPublicRefView;
  currentManager: ClubUserPublicRefView;
  newManager: ClubUserPublicRefView;
}

export interface AcceptClubManagerTransferView {
  transfer: ClubManagerTransferView;
  newManagerMembership: ClubMembershipView;
  previousManagerMembership: ClubMembershipView;
}

export interface ClubPaginatedResult<T> {
  items: T[];
  pagination: ClubPaginationMeta;
}
