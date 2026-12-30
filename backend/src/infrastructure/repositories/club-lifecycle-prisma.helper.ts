import {
  AccountStatus as PrismaAccountStatus,
  ClubInvitationStatus as PrismaClubInvitationStatus,
  ClubJoinRequestStatus as PrismaClubJoinRequestStatus,
  ClubManagerTransferStatus as PrismaClubManagerTransferStatus,
  ClubMembership as PrismaClubMembershipRecord,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ClubStatus as PrismaClubStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type { ClubMembershipEntity } from "../../domain/entities/club.entity";
import type {
  ClubInvitationEntity,
  ClubJoinRequestEntity,
  ClubManagerTransferEntity,
  ClubPublicRefRecord,
  ClubUserPublicRefRecord,
} from "../../domain/entities/club-lifecycle.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { ClubInvitationStatus } from "../../domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../domain/enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../../domain/enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../domain/enums/club-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import type { PrismaService } from "../database/prisma/prisma.service";

export type PrismaDbClient = PrismaService | Prisma.TransactionClient;

export function mapAccountStatus(status: PrismaAccountStatus): AccountStatus {
  switch (status) {
    case PrismaAccountStatus.PENDING_VERIFICATION:
      return AccountStatus.PENDING_VERIFICATION;
    case PrismaAccountStatus.ACTIVE:
      return AccountStatus.ACTIVE;
    case PrismaAccountStatus.INACTIVE:
      return AccountStatus.INACTIVE;
    case PrismaAccountStatus.BLOCKED:
      return AccountStatus.BLOCKED;
  }
}

export function mapClubStatus(status: PrismaClubStatus): ClubStatus {
  switch (status) {
    case PrismaClubStatus.ACTIVE:
      return ClubStatus.ACTIVE;
    case PrismaClubStatus.INACTIVE:
      return ClubStatus.INACTIVE;
    case PrismaClubStatus.SUSPENDED:
      return ClubStatus.SUSPENDED;
  }
}

export function mapMembershipRole(role: PrismaClubMembershipRole): ClubMembershipRole {
  return role === PrismaClubMembershipRole.MANAGER
    ? ClubMembershipRole.MANAGER
    : ClubMembershipRole.PLAYER;
}

export function mapMembershipStatus(
  status: PrismaClubMembershipStatus,
): ClubMembershipStatus {
  switch (status) {
    case PrismaClubMembershipStatus.ACTIVE:
      return ClubMembershipStatus.ACTIVE;
    case PrismaClubMembershipStatus.LEFT:
      return ClubMembershipStatus.LEFT;
    case PrismaClubMembershipStatus.REMOVED:
      return ClubMembershipStatus.REMOVED;
  }
}

export function toPrismaMembershipStatus(
  status: ClubMembershipStatus,
): PrismaClubMembershipStatus {
  switch (status) {
    case ClubMembershipStatus.ACTIVE:
      return PrismaClubMembershipStatus.ACTIVE;
    case ClubMembershipStatus.LEFT:
      return PrismaClubMembershipStatus.LEFT;
    case ClubMembershipStatus.REMOVED:
      return PrismaClubMembershipStatus.REMOVED;
  }
}

export function mapClubInvitationStatus(
  status: PrismaClubInvitationStatus,
): ClubInvitationStatus {
  switch (status) {
    case PrismaClubInvitationStatus.PENDING:
      return ClubInvitationStatus.PENDING;
    case PrismaClubInvitationStatus.ACCEPTED:
      return ClubInvitationStatus.ACCEPTED;
    case PrismaClubInvitationStatus.DECLINED:
      return ClubInvitationStatus.DECLINED;
    case PrismaClubInvitationStatus.CANCELLED:
      return ClubInvitationStatus.CANCELLED;
    case PrismaClubInvitationStatus.EXPIRED:
      return ClubInvitationStatus.EXPIRED;
  }
}

export function toPrismaClubInvitationStatus(
  status: ClubInvitationStatus,
): PrismaClubInvitationStatus {
  switch (status) {
    case ClubInvitationStatus.PENDING:
      return PrismaClubInvitationStatus.PENDING;
    case ClubInvitationStatus.ACCEPTED:
      return PrismaClubInvitationStatus.ACCEPTED;
    case ClubInvitationStatus.DECLINED:
      return PrismaClubInvitationStatus.DECLINED;
    case ClubInvitationStatus.CANCELLED:
      return PrismaClubInvitationStatus.CANCELLED;
    case ClubInvitationStatus.EXPIRED:
      return PrismaClubInvitationStatus.EXPIRED;
  }
}

export function mapClubJoinRequestStatus(
  status: PrismaClubJoinRequestStatus,
): ClubJoinRequestStatus {
  switch (status) {
    case PrismaClubJoinRequestStatus.PENDING:
      return ClubJoinRequestStatus.PENDING;
    case PrismaClubJoinRequestStatus.APPROVED:
      return ClubJoinRequestStatus.APPROVED;
    case PrismaClubJoinRequestStatus.REJECTED:
      return ClubJoinRequestStatus.REJECTED;
    case PrismaClubJoinRequestStatus.CANCELLED:
      return ClubJoinRequestStatus.CANCELLED;
  }
}

export function toPrismaClubJoinRequestStatus(
  status: ClubJoinRequestStatus,
): PrismaClubJoinRequestStatus {
  switch (status) {
    case ClubJoinRequestStatus.PENDING:
      return PrismaClubJoinRequestStatus.PENDING;
    case ClubJoinRequestStatus.APPROVED:
      return PrismaClubJoinRequestStatus.APPROVED;
    case ClubJoinRequestStatus.REJECTED:
      return PrismaClubJoinRequestStatus.REJECTED;
    case ClubJoinRequestStatus.CANCELLED:
      return PrismaClubJoinRequestStatus.CANCELLED;
  }
}

export function mapClubManagerTransferStatus(
  status: PrismaClubManagerTransferStatus,
): ClubManagerTransferStatus {
  switch (status) {
    case PrismaClubManagerTransferStatus.PENDING:
      return ClubManagerTransferStatus.PENDING;
    case PrismaClubManagerTransferStatus.ACCEPTED:
      return ClubManagerTransferStatus.ACCEPTED;
    case PrismaClubManagerTransferStatus.REJECTED:
      return ClubManagerTransferStatus.REJECTED;
    case PrismaClubManagerTransferStatus.CANCELLED:
      return ClubManagerTransferStatus.CANCELLED;
    case PrismaClubManagerTransferStatus.EXPIRED:
      return ClubManagerTransferStatus.EXPIRED;
  }
}

export function mapClubMembershipEntity(
  record: PrismaClubMembershipRecord,
): ClubMembershipEntity {
  return {
    id: record.id,
    clubId: record.clubId,
    userId: record.userId,
    role: mapMembershipRole(record.role),
    status: mapMembershipStatus(record.status),
    joinedAt: record.joinedAt,
    leftAt: record.leftAt,
    removedBy: record.removedBy,
    removalReason: record.removalReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function mapClubInvitationEntity(record: {
  id: string;
  clubId: string;
  invitedUserId: string;
  invitedBy: string;
  status: PrismaClubInvitationStatus;
  expiresAt: Date;
  respondedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): ClubInvitationEntity {
  return {
    id: record.id,
    clubId: record.clubId,
    invitedUserId: record.invitedUserId,
    invitedBy: record.invitedBy,
    status: mapClubInvitationStatus(record.status),
    expiresAt: record.expiresAt,
    respondedAt: record.respondedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function mapClubJoinRequestEntity(record: {
  id: string;
  clubId: string;
  userId: string;
  status: PrismaClubJoinRequestStatus;
  reviewedBy: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  eligibleToRequestAt: Date | null;
}): ClubJoinRequestEntity {
  return {
    id: record.id,
    clubId: record.clubId,
    userId: record.userId,
    status: mapClubJoinRequestStatus(record.status),
    reviewedBy: record.reviewedBy,
    createdAt: record.createdAt,
    reviewedAt: record.reviewedAt,
    eligibleToRequestAt: record.eligibleToRequestAt,
  };
}

export function mapClubManagerTransferEntity(record: {
  id: string;
  clubId: string;
  currentManagerId: string;
  newManagerId: string;
  status: PrismaClubManagerTransferStatus;
  requestedAt: Date;
  expiresAt: Date;
  respondedAt: Date | null;
  completedAt: Date | null;
}): ClubManagerTransferEntity {
  return {
    id: record.id,
    clubId: record.clubId,
    currentManagerId: record.currentManagerId,
    newManagerId: record.newManagerId,
    status: mapClubManagerTransferStatus(record.status),
    requestedAt: record.requestedAt,
    expiresAt: record.expiresAt,
    respondedAt: record.respondedAt,
    completedAt: record.completedAt,
  };
}

export function mapClubPublicRef(club: {
  id: string;
  name: string;
  district: string;
  logoUrl: string | null;
  status: PrismaClubStatus;
}): ClubPublicRefRecord {
  return {
    id: club.id,
    name: club.name,
    district: club.district as KeralaDistrict,
    logoUrl: club.logoUrl,
    status: mapClubStatus(club.status),
  };
}

export function mapClubUserPublicRef(user: {
  id: string;
  profile: {
    userName: string;
    displayName: string;
    profileImage: string | null;
  } | null;
}): ClubUserPublicRefRecord {
  return {
    userId: user.id,
    userName: user.profile?.userName ?? null,
    displayName: user.profile?.displayName ?? null,
    profileImageUrl: user.profile?.profileImage ?? null,
  };
}

/**
 * Global deadlock-free locking order: lock `clubs(clubId)` before any `users` row(s).
 */
export async function lockClubRow(
  tx: Prisma.TransactionClient,
  clubId: string,
): Promise<void> {
  await tx.$executeRaw(
    Prisma.sql`SELECT id FROM clubs WHERE id = ${clubId}::uuid FOR UPDATE`,
  );
}

/**
 * Lock one or more `users` rows in deterministic ascending UUID order to avoid lock-order cycles.
 */
export async function lockUserRowsSorted(
  tx: Prisma.TransactionClient,
  userIds: readonly string[],
): Promise<void> {
  const uniqueSorted = Array.from(new Set(userIds)).sort();
  for (const id of uniqueSorted) {
    await tx.$executeRaw(
      Prisma.sql`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`,
    );
  }
}

export async function hasMutualUserBlock(
  client: PrismaDbClient,
  userAId: string,
  userBId: string,
): Promise<boolean> {
  const found = await client.userBlock.findFirst({
    where: {
      OR: [
        { blockerUserId: userAId, blockedUserId: userBId },
        { blockerUserId: userBId, blockedUserId: userAId },
      ],
    },
    select: { id: true },
  });
  return Boolean(found);
}

export async function expireStaleInvitations(
  client: PrismaDbClient,
  whereExtra: Prisma.ClubInvitationWhereInput,
  now: Date = new Date(),
): Promise<void> {
  await client.clubInvitation.updateMany({
    where: {
      ...whereExtra,
      status: PrismaClubInvitationStatus.PENDING,
      expiresAt: { lte: now },
    },
    data: {
      status: PrismaClubInvitationStatus.EXPIRED,
      respondedAt: now,
    },
  });
}

export async function expireStaleTransfers(
  client: PrismaDbClient,
  whereExtra: Prisma.ClubManagerTransferWhereInput,
  now: Date = new Date(),
): Promise<void> {
  await client.clubManagerTransfer.updateMany({
    where: {
      ...whereExtra,
      status: PrismaClubManagerTransferStatus.PENDING,
      expiresAt: { lte: now },
    },
    data: {
      status: PrismaClubManagerTransferStatus.EXPIRED,
      respondedAt: now,
    },
  });
}

export async function cancelConflictingPendingInvitesAndJoinRequests(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    acceptedInvitationId?: string;
    approvedJoinRequestId?: string;
    now: Date;
  },
): Promise<void> {
  await Promise.all([
    tx.clubInvitation.updateMany({
      where: {
        invitedUserId: input.userId,
        status: PrismaClubInvitationStatus.PENDING,
        ...(input.acceptedInvitationId
          ? { id: { not: input.acceptedInvitationId } }
          : {}),
      },
      data: {
        status: PrismaClubInvitationStatus.CANCELLED,
        respondedAt: input.now,
      },
    }),
    tx.clubJoinRequest.updateMany({
      where: {
        userId: input.userId,
        status: PrismaClubJoinRequestStatus.PENDING,
        ...(input.approvedJoinRequestId
          ? { id: { not: input.approvedJoinRequestId } }
          : {}),
      },
      data: {
        status: PrismaClubJoinRequestStatus.CANCELLED,
        reviewedAt: input.now,
      },
    }),
  ]);
}

export async function cancelPendingTransferIfProposedPlayerDeparts(
  tx: Prisma.TransactionClient,
  input: {
    clubId: string;
    departingPlayerUserId: string;
    now: Date;
  },
): Promise<void> {
  await tx.clubManagerTransfer.updateMany({
    where: {
      clubId: input.clubId,
      newManagerId: input.departingPlayerUserId,
      status: PrismaClubManagerTransferStatus.PENDING,
    },
    data: {
      status: PrismaClubManagerTransferStatus.CANCELLED,
      respondedAt: input.now,
    },
  });
}
