import { Injectable } from "@nestjs/common";
import {
  ClubInvitationStatus as PrismaClubInvitationStatus,
  ClubJoinRequest as PrismaClubJoinRequestRecord,
  ClubJoinRequestStatus as PrismaClubJoinRequestStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type { ClubJoinRequestEntity } from "../../domain/entities/club-lifecycle.entity";
import {
  DuplicatePendingJoinRequestException,
  InvalidRequestStateException,
  ResourceNotFoundException,
  UnauthorizedClubActionException,
  UserAlreadyInClubException,
} from "../../domain/exceptions/domain.exception";
import {
  assertCanApproveJoinRequest,
  assertCanCancelJoinRequest,
  assertCanRejectJoinRequest,
  assertCanSubmitJoinRequest,
  computeJoinRequestEligibleAt,
} from "../../domain/policies/club-lifecycle.policy";
import {
  type ApproveClubJoinRequestResult,
  CLUB_JOIN_REQUEST_REPOSITORY,
  type IClubJoinRequestRepository,
  type ListClubJoinRequestsFilter,
  type ListClubJoinRequestsPageResult,
  type ListOwnJoinRequestsFilter,
  type ListOwnJoinRequestsPageResult,
} from "../../domain/repositories/club-join-request.repository.interface";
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
  mapClubJoinRequestEntity,
  mapClubJoinRequestStatus,
  mapClubMembershipEntity,
  mapClubPublicRef,
  mapClubStatus,
  mapClubUserPublicRef,
  mapMembershipStatus,
  toPrismaClubJoinRequestStatus,
} from "./club-lifecycle-prisma.helper";

export { CLUB_JOIN_REQUEST_REPOSITORY };

@Injectable()
export class PrismaClubJoinRequestRepository
  extends BasePrismaRepository<
    PrismaClubJoinRequestRecord,
    Prisma.ClubJoinRequestWhereUniqueInput,
    Prisma.ClubJoinRequestWhereInput,
    Prisma.ClubJoinRequestCreateInput,
    Prisma.ClubJoinRequestUpdateInput
  >
  implements IClubJoinRequestRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaClubJoinRequestRecord,
    Prisma.ClubJoinRequestWhereUniqueInput,
    Prisma.ClubJoinRequestWhereInput,
    Prisma.ClubJoinRequestCreateInput,
    Prisma.ClubJoinRequestUpdateInput
  > {
    return (tx ?? this.prisma).clubJoinRequest;
  }

  async submitJoinRequest(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity> {
    try {
      return await this.runInTransaction(async (tx) => {
        await lockClubRow(tx, input.clubId);
        await lockUserRowsSorted(tx, [input.userId]);

        const now = new Date();
        await expireStaleInvitations(
          tx,
          { clubId: input.clubId, invitedUserId: input.userId },
          now,
        );

        const [
          club,
          activeManagerMembership,
          callerAccount,
          callerActiveMembership,
          latestClubMembership,
          pendingJoinRequest,
          pendingInvitation,
          latestRejected,
        ] = await Promise.all([
          tx.club.findUnique({
            where: { id: input.clubId },
            select: { status: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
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
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.userId,
            },
            orderBy: [{ joinedAt: "desc" }, { createdAt: "desc" }],
            select: { status: true },
          }),
          tx.clubJoinRequest.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.userId,
              status: PrismaClubJoinRequestStatus.PENDING,
            },
            select: { id: true },
          }),
          tx.clubInvitation.findFirst({
            where: {
              clubId: input.clubId,
              invitedUserId: input.userId,
              status: PrismaClubInvitationStatus.PENDING,
            },
            select: { id: true },
          }),
          tx.clubJoinRequest.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.userId,
              status: PrismaClubJoinRequestStatus.REJECTED,
            },
            orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
            select: { eligibleToRequestAt: true },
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

        assertCanSubmitJoinRequest({
          clubStatus: mapClubStatus(club.status),
          clubHasActiveManager: Boolean(activeManagerMembership),
          callerAccount: callerAccount
            ? {
                status: mapAccountStatus(callerAccount.status),
                erasureCompletedAt: callerAccount.erasureCompletedAt,
              }
            : null,
          callerHasActiveMembership: Boolean(callerActiveMembership),
          latestClubMembershipStatus: latestClubMembership
            ? mapMembershipStatus(latestClubMembership.status)
            : null,
          hasMutualBlockWithManager: mutualBlock,
          hasPendingJoinRequest: Boolean(pendingJoinRequest),
          hasPendingInvitation: Boolean(pendingInvitation),
          latestRejectedEligibleAt: latestRejected?.eligibleToRequestAt ?? null,
          now,
        });

        const created = await tx.clubJoinRequest.create({
          data: {
            clubId: input.clubId,
            userId: input.userId,
            status: PrismaClubJoinRequestStatus.PENDING,
          },
        });

        return mapClubJoinRequestEntity(created);
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some((f) =>
            f.includes("club_join_requests_one_pending_per_club_user_idx"),
          )
        ) {
          throw new DuplicatePendingJoinRequestException();
        }
      }
      throw error;
    }
  }

  async listOwnJoinRequests(
    filter: ListOwnJoinRequestsFilter,
  ): Promise<ListOwnJoinRequestsPageResult> {
    const where: Prisma.ClubJoinRequestWhereInput = {
      userId: filter.userId,
      ...(filter.status
        ? { status: toPrismaClubJoinRequestStatus(filter.status) }
        : {}),
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.clubJoinRequest.findMany({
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
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubJoinRequest.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        joinRequest: mapClubJoinRequestEntity(row),
        club: mapClubPublicRef(row.club),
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

  async cancelJoinRequest(input: {
    requestId: string;
    userId: string;
  }): Promise<ClubJoinRequestEntity> {
    return await this.runInTransaction(async (tx) => {
      const request = await tx.clubJoinRequest.findUnique({
        where: { id: input.requestId },
      });

      if (!request) {
        throw new ResourceNotFoundException("Club join request was not found.");
      }

      assertCanCancelJoinRequest({
        callerUserId: input.userId,
        requestUserId: request.userId,
        requestStatus: mapClubJoinRequestStatus(request.status),
      });

      const updated = await tx.clubJoinRequest.updateMany({
        where: {
          id: request.id,
          userId: input.userId,
          status: PrismaClubJoinRequestStatus.PENDING,
        },
        data: {
          status: PrismaClubJoinRequestStatus.CANCELLED,
          reviewedAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        throw new InvalidRequestStateException();
      }

      const refreshed = await tx.clubJoinRequest.findUniqueOrThrow({
        where: { id: request.id },
      });

      return mapClubJoinRequestEntity(refreshed);
    });
  }

  async listClubJoinRequests(
    filter: ListClubJoinRequestsFilter,
  ): Promise<ListClubJoinRequestsPageResult> {
    const where: Prisma.ClubJoinRequestWhereInput = {
      clubId: filter.clubId,
      status: toPrismaClubJoinRequestStatus(filter.status),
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

      const [foundRows, count] = await Promise.all([
        tx.clubJoinRequest.findMany({
          where,
          include: {
            user: {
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
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubJoinRequest.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        joinRequest: mapClubJoinRequestEntity(row),
        applicant: mapClubUserPublicRef(row.user),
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

  async approveJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ApproveClubJoinRequestResult> {
    try {
      return await this.runInTransaction(async (tx) => {
        await lockClubRow(tx, input.clubId);

        const [club, activeManagerMembership, request] = await Promise.all([
          tx.club.findUnique({
            where: { id: input.clubId },
            select: { status: true },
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
          tx.clubJoinRequest.findFirst({
            where: { id: input.requestId, clubId: input.clubId },
          }),
        ]);

        if (!club) {
          throw new ResourceNotFoundException("Club was not found.");
        }

        if (!activeManagerMembership) {
          throw new UnauthorizedClubActionException();
        }

        if (!request) {
          throw new ResourceNotFoundException(
            "Club join request was not found.",
          );
        }

        await lockUserRowsSorted(tx, [request.userId]);

        const [applicantAccount, applicantActiveMembership, mutualBlock] =
          await Promise.all([
            tx.user.findUnique({
              where: { id: request.userId },
              select: { status: true, erasureCompletedAt: true },
            }),
            tx.clubMembership.findFirst({
              where: {
                userId: request.userId,
                status: PrismaClubMembershipStatus.ACTIVE,
              },
              select: { id: true },
            }),
            hasMutualUserBlock(tx, input.managerUserId, request.userId),
          ]);

        assertCanApproveJoinRequest({
          callerIsActiveManager: true,
          clubStatus: mapClubStatus(club.status),
          requestStatus: mapClubJoinRequestStatus(request.status),
          applicantAccount: applicantAccount
            ? {
                status: mapAccountStatus(applicantAccount.status),
                erasureCompletedAt: applicantAccount.erasureCompletedAt,
              }
            : null,
          applicantHasActiveMembership: Boolean(applicantActiveMembership),
          hasMutualBlock: mutualBlock,
        });

        const now = new Date();
        const updatedReq = await tx.clubJoinRequest.updateMany({
          where: {
            id: request.id,
            clubId: input.clubId,
            status: PrismaClubJoinRequestStatus.PENDING,
          },
          data: {
            status: PrismaClubJoinRequestStatus.APPROVED,
            reviewedBy: input.managerUserId,
            reviewedAt: now,
          },
        });

        if (updatedReq.count !== 1) {
          throw new InvalidRequestStateException();
        }

        const [approvedRecord, createdMembership] = await Promise.all([
          tx.clubJoinRequest.findUniqueOrThrow({
            where: { id: request.id },
          }),
          tx.clubMembership.create({
            data: {
              clubId: input.clubId,
              userId: request.userId,
              role: PrismaClubMembershipRole.PLAYER,
              status: PrismaClubMembershipStatus.ACTIVE,
              joinedAt: now,
            },
          }),
        ]);

        await cancelConflictingPendingInvitesAndJoinRequests(tx, {
          userId: request.userId,
          approvedJoinRequestId: request.id,
          now,
        });

        return {
          joinRequest: mapClubJoinRequestEntity(approvedRecord),
          membership: mapClubMembershipEntity(createdMembership),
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
  }

  async rejectJoinRequest(input: {
    clubId: string;
    requestId: string;
    managerUserId: string;
  }): Promise<ClubJoinRequestEntity> {
    return await this.runInTransaction(async (tx) => {
      await lockClubRow(tx, input.clubId);

      const [club, activeManagerMembership, request] = await Promise.all([
        tx.club.findUnique({
          where: { id: input.clubId },
          select: { status: true },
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
        tx.clubJoinRequest.findFirst({
          where: { id: input.requestId, clubId: input.clubId },
        }),
      ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      if (!activeManagerMembership) {
        throw new UnauthorizedClubActionException();
      }

      if (!request) {
        throw new ResourceNotFoundException("Club join request was not found.");
      }

      assertCanRejectJoinRequest({
        callerIsActiveManager: true,
        clubStatus: mapClubStatus(club.status),
        requestStatus: mapClubJoinRequestStatus(request.status),
      });

      const now = new Date();
      const eligibleToRequestAt = computeJoinRequestEligibleAt(now);

      const updated = await tx.clubJoinRequest.updateMany({
        where: {
          id: request.id,
          clubId: input.clubId,
          status: PrismaClubJoinRequestStatus.PENDING,
        },
        data: {
          status: PrismaClubJoinRequestStatus.REJECTED,
          reviewedBy: input.managerUserId,
          reviewedAt: now,
          eligibleToRequestAt,
        },
      });

      if (updated.count !== 1) {
        throw new InvalidRequestStateException();
      }

      const refreshed = await tx.clubJoinRequest.findUniqueOrThrow({
        where: { id: request.id },
      });

      return mapClubJoinRequestEntity(refreshed);
    });
  }
}
