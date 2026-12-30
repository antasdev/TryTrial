import type { ClubMembershipEntity } from "../../domain/entities/club.entity";
import type {
  ClubInvitationEntity,
  ClubJoinRequestEntity,
  ClubManagerTransferEntity,
  ClubPublicRefRecord,
  ClubUserPublicRefRecord,
} from "../../domain/entities/club-lifecycle.entity";
import type {
  ClubInvitationView,
  ClubJoinRequestView,
  ClubManagerTransferView,
  ClubMembershipView,
  ClubPublicRefView,
  ClubUserPublicRefView,
} from "../dto/club-lifecycle.dto";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";

export function toClubPublicRefView(
  club: ClubPublicRefRecord,
  fileStorageService: Pick<IFileStorageService, "resolvePublicUrl">,
): ClubPublicRefView {
  return {
    id: club.id,
    name: club.name,
    district: club.district,
    logoUrl: club.logoUrl
      ? fileStorageService.resolvePublicUrl(club.logoUrl)
      : null,
    status: club.status,
  };
}

export function toClubUserPublicRefView(
  user: ClubUserPublicRefRecord,
  fileStorageService: Pick<IFileStorageService, "resolvePublicUrl">,
): ClubUserPublicRefView {
  return {
    userId: user.userId,
    userName: user.userName,
    displayName: user.displayName,
    profileImageUrl: user.profileImageUrl
      ? fileStorageService.resolvePublicUrl(user.profileImageUrl)
      : null,
  };
}

export function toClubInvitationView(
  entity: ClubInvitationEntity,
): ClubInvitationView {
  return {
    id: entity.id,
    clubId: entity.clubId,
    invitedUserId: entity.invitedUserId,
    invitedBy: entity.invitedBy,
    status: entity.status,
    expiresAt: entity.expiresAt.toISOString(),
    respondedAt: entity.respondedAt ? entity.respondedAt.toISOString() : null,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export function toClubJoinRequestView(
  entity: ClubJoinRequestEntity,
): ClubJoinRequestView {
  return {
    id: entity.id,
    clubId: entity.clubId,
    userId: entity.userId,
    status: entity.status,
    reviewedBy: entity.reviewedBy,
    createdAt: entity.createdAt.toISOString(),
    reviewedAt: entity.reviewedAt ? entity.reviewedAt.toISOString() : null,
    eligibleToRequestAt: entity.eligibleToRequestAt
      ? entity.eligibleToRequestAt.toISOString()
      : null,
  };
}

export function toClubMembershipView(
  entity: ClubMembershipEntity,
): ClubMembershipView {
  return {
    id: entity.id,
    clubId: entity.clubId,
    userId: entity.userId,
    role: entity.role,
    status: entity.status,
    joinedAt: entity.joinedAt.toISOString(),
    leftAt: entity.leftAt ? entity.leftAt.toISOString() : null,
    removedBy: entity.removedBy,
    removalReason: entity.removalReason,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export function toClubManagerTransferView(
  entity: ClubManagerTransferEntity,
): ClubManagerTransferView {
  return {
    id: entity.id,
    clubId: entity.clubId,
    currentManagerId: entity.currentManagerId,
    newManagerId: entity.newManagerId,
    status: entity.status,
    requestedAt: entity.requestedAt.toISOString(),
    expiresAt: entity.expiresAt.toISOString(),
    respondedAt: entity.respondedAt ? entity.respondedAt.toISOString() : null,
    completedAt: entity.completedAt ? entity.completedAt.toISOString() : null,
  };
}
