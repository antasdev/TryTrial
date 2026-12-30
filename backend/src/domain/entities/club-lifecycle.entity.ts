import type { ClubEntity, ClubMembershipEntity } from "./club.entity";
import type { ClubInvitationStatus } from "../enums/club-invitation-status.enum";
import type { ClubJoinRequestStatus } from "../enums/club-join-request-status.enum";
import type { ClubManagerTransferStatus } from "../enums/club-manager-transfer-status.enum";
import type { ClubMembershipRole } from "../enums/club-membership-role.enum";
import type { ClubStatus } from "../enums/club-status.enum";
import type { KeralaDistrict } from "../enums/kerala-district.enum";

export interface ClubInvitationEntity {
  id: string;
  clubId: string;
  invitedUserId: string;
  invitedBy: string;
  status: ClubInvitationStatus;
  expiresAt: Date;
  respondedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClubPublicRefRecord {
  id: string;
  name: string;
  district: KeralaDistrict;
  logoUrl: string | null;
  status: ClubStatus;
}

export interface ClubUserPublicRefRecord {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
}

export interface ReceivedClubInvitationRecord {
  invitation: ClubInvitationEntity;
  club: ClubPublicRefRecord;
  inviter: ClubUserPublicRefRecord;
}

export interface SentClubInvitationRecord {
  invitation: ClubInvitationEntity;
  invitedUser: ClubUserPublicRefRecord;
}

export interface ClubJoinRequestEntity {
  id: string;
  clubId: string;
  userId: string;
  status: ClubJoinRequestStatus;
  reviewedBy: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  eligibleToRequestAt: Date | null;
}

export interface OwnClubJoinRequestRecord {
  joinRequest: ClubJoinRequestEntity;
  club: ClubPublicRefRecord;
}

export interface ClubJoinRequestQueueRecord {
  joinRequest: ClubJoinRequestEntity;
  applicant: ClubUserPublicRefRecord;
}

export interface ClubMemberPositionRecord {
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

export interface ClubActiveMemberRecord {
  membershipId: string;
  userId: string;
  role: ClubMembershipRole;
  joinedAt: Date;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
  positions: ClubMemberPositionRecord[];
}

export interface OwnActiveMembershipRecord {
  membership: ClubMembershipEntity;
  club: ClubPublicRefRecord;
}

export interface OwnMembershipHistoryRecord {
  membership: ClubMembershipEntity;
  club: ClubPublicRefRecord;
}

export interface ClubMembershipHistoryRecord {
  membership: ClubMembershipEntity;
  member: ClubUserPublicRefRecord;
}

export interface ClubManagerTransferEntity {
  id: string;
  clubId: string;
  currentManagerId: string;
  newManagerId: string;
  status: ClubManagerTransferStatus;
  requestedAt: Date;
  expiresAt: Date;
  respondedAt: Date | null;
  completedAt: Date | null;
}

export interface ClubManagerTransferDetailRecord {
  transfer: ClubManagerTransferEntity;
  club: ClubPublicRefRecord;
  currentManager: ClubUserPublicRefRecord;
  newManager: ClubUserPublicRefRecord;
}

export type ClubSummaryRef = Pick<
  ClubEntity,
  "id" | "name" | "district" | "logoUrl" | "status"
>;
