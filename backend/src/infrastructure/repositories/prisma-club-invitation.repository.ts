import { Injectable } from "@nestjs/common";
import {
  ClubInvitation as PrismaClubInvitationRecord,
  ClubInvitationStatus as PrismaClubInvitationStatus,
  ClubJoinRequestStatus as PrismaClubJoinRequestStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type { ClubInvitationEntity } from "../../domain/entities/club-lifecycle.entity";
import { ClubStatus } from "../../domain/enums/club-status.enum";
import {
  DuplicatePendingInvitationException,
  ForbiddenActionException,
  InvalidClubStateException,
  InvitationExpiredException,
  InvitationNotPendingException,
  ResourceNotFoundException,
  UnauthorizedClubActionException,
  UserAlreadyInClubException,
} from "../../domain/exceptions/domain.exception";
import {
  assertCanAcceptClubInvitation,
  assertCanCancelClubInvitation,
  assertCanCreateClubInvitation,
  assertCanDeclineClubInvitation,
  computeClubInvitationExpiresAt,
  isTimestampExpired,
} from "../../domain/policies/club-lifecycle.policy";
import {
  type AcceptClubInvitationResult,
  CLUB_INVITATION_REPOSITORY,
  type CreateClubInvitationInput,
  type IClubInvitationRepository,
  type ListReceivedInvitationsFilter,
  type ListReceivedInvitationsPageResult,
  type ListSentInvitationsFilter,
  type ListSentInvitationsPageResult,
} from "../../domain/repositories/club-invitation.repository.interface";
import {
  extractUniqueConstraintFields,
  isPrismaUniqueConstraintError,
} from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  type PrismaModelDelegate,
} from "./base-prisma.repository";
import {
  cancelConflictingPendingInvitesAndJoinRequests,
  expireStaleInvitations,
  hasMutualUserBlock,
  lockClubRow,
  lockUserRowsSorted,
  mapAccountStatus,
  mapClubInvitationEntity,
  mapClubInvitationStatus,
  mapClubMembershipEntity,
  mapClubPublicRef,
  mapClubStatus,
  mapClubUserPublicRef,
  toPrismaClubInvitationStatus,
} from "./club-lifecycle-prisma.helper";

export { CLUB_INVITATION_REPOSITORY };

@Injectable()
export class PrismaClubInvitationRepository
  extends BasePrismaRepository<
    PrismaClubInvitationRecord,
    Prisma.ClubInvitationWhereUniqueInput,
    Prisma.ClubInvitationWhereInput,
    Prisma.ClubInvitationCreateInput,
    Prisma.ClubInvitationUpdateInput
  >
  implements IClubInvitationRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaClubInvitationRecord,
    Prisma.ClubInvitationWhereUniqueInput,
    Prisma.ClubInvitationWhereInput,
    Prisma.ClubInvitationCreateInput,
    Prisma.ClubInvitationUpdateInput
  > {
    return (tx ?? this.prisma).clubInvitation;
  }

  async resolveUserIdByUsername(username: string): Promise<string | null> {
    const normalized = username.trim().toLowerCase();
    if (!normalized) {
      return null;
    }

    const profile = await this.prisma.userProfile.findUnique({
      where: { userName: normalized },
      select: { userId: true },
    });

    return profile?.userId ?? null;
  }

  async createInvitation(
    input: CreateClubInvitationInput,
  ): Promise<ClubInvitationEntity> {
    try {
      return await this.runInTransaction(async (tx) => {
        await lockClubRow(tx, input.clubId);
        await lockUserRowsSorted(tx, [
          input.managerUserId,
          input.invitedUserId,
        ]);

        const now = new Date();
        await expireStaleInvitations(
          tx,
          { clubId: input.clubId, invitedUserId: input.invitedUserId },
          now,
        );

        const [
          club,
          activeManagerMembership,
          targetUser,
          targetActiveMembership,
          mutualBlock,
          pendingInvitation,
          pendingJoinRequest,
        ] = await Promise.all([
          tx.club.findUnique({
            where: { id: input.clubId },
            select: { id: true, status: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.managerUserId,
              role: PrismaClubMembershipRole.MANAGER,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
            select: { id: true },
          }),
          tx.user.findUnique({
            where: { id: input.invitedUserId },
            select: { status: true, erasureCompletedAt: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              userId: input.invitedUserId,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
            select: { id: true },
          }),
          hasMutualUserBlock(tx, input.managerUserId, input.invitedUserId),
          tx.clubInvitation.findFirst({
            where: {
              clubId: input.clubId,
              invitedUserId: input.invitedUserId,
              status: PrismaClubInvitationStatus.PENDING,
            },
            select: { id: true },
          }),
          tx.clubJoinRequest.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.invitedUserId,
              status: PrismaClubJoinRequestStatus.PENDING,
            },
            select: { id: true },
          }),
        ]);

        if (!club) {
          throw new ResourceNotFoundException("Club was not found.");
        }

        assertCanCreateClubInvitation({
          managerUserId: input.managerUserId,
          invitedUserId: input.invitedUserId,
          clubStatus: mapClubStatus(club.status),
          callerIsActiveManager: Boolean(activeManagerMembership),
          targetUser: targetUser
            ? {
                status: mapAccountStatus(targetUser.status),
                erasureCompletedAt: targetUser.erasureCompletedAt,
              }
            : null,
          targetHasActiveMembership: Boolean(targetActiveMembership),
          hasMutualBlock: mutualBlock,
          hasPendingInvitation: Boolean(pendingInvitation),
          hasPendingJoinRequest: Boolean(pendingJoinRequest),
        });

        const created = await tx.clubInvitation.create({
          data: {
            clubId: input.clubId,
            invitedUserId: input.invitedUserId,
            invitedBy: input.managerUserId,
            status: PrismaClubInvitationStatus.PENDING,
            expiresAt: computeClubInvitationExpiresAt(now),
          },
        });

        return mapClubInvitationEntity(created);
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some((f) =>
            f.includes("club_invitations_one_pending_per_club_user_idx"),
          )
        ) {
          throw new DuplicatePendingInvitationException();
        }
      }
      throw error;
    }
  }

  async listReceivedInvitations(
    filter: ListReceivedInvitationsFilter,
  ): Promise<ListReceivedInvitationsPageResult> {
    const now = new Date();
    const where: Prisma.ClubInvitationWhereInput = {
      invitedUserId: filter.userId,
      ...(filter.status
        ? { status: toPrismaClubInvitationStatus(filter.status) }
        : {}),
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      await expireStaleInvitations(tx, { invitedUserId: filter.userId }, now);

      const [foundRows, count] = await Promise.all([
        tx.clubInvitation.findMany({
          where,
          include: {
            club: {
              select: {
                id: true,
                name: true,
                district: true,
                logoUrl: true,
                status: true,
              },
            },
            inviter: {
              select: {
                id: true,
                profile: {
                  select: {
                    userName: true,
                    displayName: true,
                    profileImage: true,
                  },
                },
              },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubInvitation.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        invitation: mapClubInvitationEntity(row),
        club: mapClubPublicRef(row.club),
        inviter: mapClubUserPublicRef(row.inviter),
      })),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        totalItems,
        totalPages,
        hasNextPage: filter.page < totalPages,
        hasPreviousPage: filter.page > 1 && totalPages > 0,
      },
    };
  }

  async listSentInvitations(
    filter: ListSentInvitationsFilter,
  ): Promise<ListSentInvitationsPageResult> {
    const now = new Date();
    const where: Prisma.ClubInvitationWhereInput = {
      clubId: filter.clubId,
      ...(filter.status
        ? { status: toPrismaClubInvitationStatus(filter.status) }
        : {}),
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [club, activeManagerMembership] = await Promise.all([
        tx.club.findUnique({
          where: { id: filter.clubId },
          select: { id: true },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: filter.clubId,
            userId: filter.managerUserId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
      ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      if (!activeManagerMembership) {
        throw new UnauthorizedClubActionException();
      }

      await expireStaleInvitations(tx, { clubId: filter.clubId }, now);

      const [foundRows, count] = await Promise.all([
        tx.clubInvitation.findMany({
          where,
          include: {
            invitedUser: {
              select: {
                id: true,
                profile: {
                  select: {
                    userName: true,
                    displayName: true,
                    profileImage: true,
                  },
                },
              },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubInvitation.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        invitation: mapClubInvitationEntity(row),
        invitedUser: mapClubUserPublicRef(row.invitedUser),
      })),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        totalItems,
        totalPages,
        hasNextPage: filter.page < totalPages,
        hasPreviousPage: filter.page > 1 && totalPages > 0,
      },
    };
  }

  async acceptInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<AcceptClubInvitationResult> {
    const preLookup = await this.prisma.clubInvitation.findUnique({
      where: { id: input.invitationId },
      select: { id: true, clubId: true, invitedUserId: true },
    });

    if (!preLookup) {
      throw new ResourceNotFoundException("Club invitation was not found.");
    }

    if (preLookup.invitedUserId !== input.userId) {
      throw new ForbiddenActionException(
        "You are not authorized to respond to this invitation.",
      );
    }

    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "ACCEPTED"; data: AcceptClubInvitationResult };

    let outcome: Outcome;
    try {
      outcome = await this.runInTransaction<Outcome>(async (tx) => {
        await lockClubRow(tx, preLookup.clubId);
        await lockUserRowsSorted(tx, [input.userId]);

        const now = new Date();
        const invitation = await tx.clubInvitation.findUnique({
          where: { id: input.invitationId },
        });
        if (!invitation) {
          throw new ResourceNotFoundException("Club invitation was not found.");
        }

        if (invitation.invitedUserId !== input.userId) {
          throw new ForbiddenActionException(
            "You are not authorized to respond to this invitation.",
          );
        }

        if (
          invitation.status === PrismaClubInvitationStatus.PENDING &&
          isTimestampExpired(invitation.expiresAt, now)
        ) {
          await tx.clubInvitation.updateMany({
            where: {
              id: invitation.id,
              status: PrismaClubInvitationStatus.PENDING,
              expiresAt: { lte: now },
            },
            data: {
              status: PrismaClubInvitationStatus.EXPIRED,
              respondedAt: now,
            },
          });
          return { kind: "EXPIRED" };
        }

        if (invitation.status === PrismaClubInvitationStatus.EXPIRED) {
          return { kind: "EXPIRED" };
        }

        const [club, activeManagerMembership, callerAccount, activeMembership] =
          await Promise.all([
            tx.club.findUnique({
              where: { id: invitation.clubId },
              select: { status: true },
            }),
            tx.clubMembership.findFirst({
              where: {
                clubId: invitation.clubId,
                role: PrismaClubMembershipRole.MANAGER,
                status: PrismaClubMembershipStatus.ACTIVE,
              },
              select: { userId: true },
            }),
            tx.user.findUnique({
              where: { id: input.userId },
              select: { status: true, erasureCompletedAt: true },
            }),
            tx.clubMembership.findFirst({
              where: {
                userId: input.userId,
                status: PrismaClubMembershipStatus.ACTIVE,
              },
              select: { id: true },
            }),
          ]);

        if (!club) {
          throw new ResourceNotFoundException("Club was not found.");
        }

        const mutualBlock = activeManagerMembership
          ? await hasMutualUserBlock(
              tx,
              input.userId,
              activeManagerMembership.userId,
            )
          : false;

        assertCanAcceptClubInvitation({
          callerUserId: input.userId,
          invitationInvitedUserId: invitation.invitedUserId,
          invitationStatus: mapClubInvitationStatus(invitation.status),
          clubStatus: mapClubStatus(club.status),
          clubHasActiveManager: Boolean(activeManagerMembership),
          callerAccount: callerAccount
            ? {
                status: mapAccountStatus(callerAccount.status),
                erasureCompletedAt: callerAccount.erasureCompletedAt,
              }
            : null,
          callerHasActiveMembership: Boolean(activeMembership),
          hasMutualBlockWithManager: mutualBlock,
        });

        const updatedInv = await tx.clubInvitation.updateMany({
          where: {
            id: invitation.id,
            invitedUserId: input.userId,
            status: PrismaClubInvitationStatus.PENDING,
            expiresAt: { gt: now },
          },
          data: {
            status: PrismaClubInvitationStatus.ACCEPTED,
            respondedAt: now,
          },
        });

        if (updatedInv.count !== 1) {
          throw new InvitationNotPendingException();
        }

        const [acceptedRecord, createdMembership] = await Promise.all([
          tx.clubInvitation.findUniqueOrThrow({
            where: { id: invitation.id },
          }),
          tx.clubMembership.create({
            data: {
              clubId: invitation.clubId,
              userId: input.userId,
              role: PrismaClubMembershipRole.PLAYER,
              status: PrismaClubMembershipStatus.ACTIVE,
              joinedAt: now,
            },
          }),
        ]);

        await cancelConflictingPendingInvitesAndJoinRequests(tx, {
          userId: input.userId,
          acceptedInvitationId: invitation.id,
          now,
        });

        return {
          kind: "ACCEPTED",
          data: {
            invitation: mapClubInvitationEntity(acceptedRecord),
            membership: mapClubMembershipEntity(createdMembership),
          },
        };
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some(
            (f) =>
              f.includes("club_memberships_one_active_per_user_idx") ||
              f === "user_id" ||
              f === "userId",
          )
        ) {
          throw new UserAlreadyInClubException();
        }
      }
      throw error;
    }

    if (outcome.kind === "EXPIRED") {
      throw new InvitationExpiredException();
    }

    return outcome.data;
  }

  async declineInvitation(input: {
    invitationId: string;
    userId: string;
  }): Promise<ClubInvitationEntity> {
    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "DECLINED"; data: ClubInvitationEntity };

    const outcome = await this.runInTransaction<Outcome>(async (tx) => {
      const now = new Date();
      const invitation = await tx.clubInvitation.findUnique({
        where: { id: input.invitationId },
      });

      if (!invitation) {
        throw new ResourceNotFoundException("Club invitation was not found.");
      }

      if (invitation.invitedUserId !== input.userId) {
        throw new ForbiddenActionException(
          "You are not authorized to respond to this invitation.",
        );
      }

      if (
        invitation.status === PrismaClubInvitationStatus.PENDING &&
        isTimestampExpired(invitation.expiresAt, now)
      ) {
        await tx.clubInvitation.updateMany({
          where: {
            id: invitation.id,
            status: PrismaClubInvitationStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: PrismaClubInvitationStatus.EXPIRED,
            respondedAt: now,
          },
        });
        return { kind: "EXPIRED" };
      }

      if (invitation.status === PrismaClubInvitationStatus.EXPIRED) {
        return { kind: "EXPIRED" };
      }

      assertCanDeclineClubInvitation({
        callerUserId: input.userId,
        invitationInvitedUserId: invitation.invitedUserId,
        invitationStatus: mapClubInvitationStatus(invitation.status),
      });

      const updated = await tx.clubInvitation.updateMany({
        where: {
          id: invitation.id,
          invitedUserId: input.userId,
          status: PrismaClubInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PrismaClubInvitationStatus.DECLINED,
          respondedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new InvitationNotPendingException();
      }

      const refreshed = await tx.clubInvitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });

      return {
        kind: "DECLINED",
        data: mapClubInvitationEntity(refreshed),
      };
    });

    if (outcome.kind === "EXPIRED") {
      throw new InvitationExpiredException();
    }

    return outcome.data;
  }

  async cancelInvitation(input: {
    invitationId: string;
    managerUserId: string;
  }): Promise<ClubInvitationEntity> {
    const preLookup = await this.prisma.clubInvitation.findUnique({
      where: { id: input.invitationId },
      select: { id: true, clubId: true },
    });

    if (!preLookup) {
      throw new ResourceNotFoundException("Club invitation was not found.");
    }

    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "CANCELLED"; data: ClubInvitationEntity };

    const outcome = await this.runInTransaction<Outcome>(async (tx) => {
      await lockClubRow(tx, preLookup.clubId);

      const now = new Date();
      const [invitation, club, activeManagerMembership] = await Promise.all([
        tx.clubInvitation.findUnique({
          where: { id: input.invitationId },
        }),
        tx.club.findUnique({
          where: { id: preLookup.clubId },
          select: { status: true },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: preLookup.clubId,
            userId: input.managerUserId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
      ]);

      if (!invitation || !club) {
        throw new ResourceNotFoundException("Club invitation was not found.");
      }

      if (!activeManagerMembership) {
        throw new UnauthorizedClubActionException();
      }

      if (mapClubStatus(club.status) !== ClubStatus.ACTIVE) {
        throw new InvalidClubStateException();
      }

      if (
        invitation.status === PrismaClubInvitationStatus.EXPIRED ||
        (invitation.status === PrismaClubInvitationStatus.PENDING &&
          isTimestampExpired(invitation.expiresAt, now))
      ) {
        if (invitation.status === PrismaClubInvitationStatus.PENDING) {
          await tx.clubInvitation.updateMany({
            where: {
              id: invitation.id,
              status: PrismaClubInvitationStatus.PENDING,
              expiresAt: { lte: now },
            },
            data: {
              status: PrismaClubInvitationStatus.EXPIRED,
              respondedAt: now,
            },
          });
        }
        return { kind: "EXPIRED" };
      }

      assertCanCancelClubInvitation({
        callerIsActiveManager: true,
        clubStatus: ClubStatus.ACTIVE,
        invitationStatus: mapClubInvitationStatus(invitation.status),
      });

      const updated = await tx.clubInvitation.updateMany({
        where: {
          id: invitation.id,
          status: PrismaClubInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PrismaClubInvitationStatus.CANCELLED,
          respondedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new InvitationNotPendingException();
      }

      const refreshed = await tx.clubInvitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });

      return {
        kind: "CANCELLED",
        data: mapClubInvitationEntity(refreshed),
      };
    });

    if (outcome.kind === "EXPIRED") {
      throw new InvitationExpiredException();
    }

    return outcome.data;
  }
}
