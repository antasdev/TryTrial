import { Injectable } from "@nestjs/common";
import {
  ClubMembership as PrismaClubMembershipRecord,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type { ClubMembershipEntity } from "../../domain/entities/club.entity";
import type {
  OwnActiveMembershipRecord,
} from "../../domain/entities/club-lifecycle.entity";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import {
  InvalidClubStateException,
  ResourceNotFoundException,
  UnauthorizedClubActionException,
} from "../../domain/exceptions/domain.exception";
import {
  assertCanLeaveClub,
  assertCanRemoveClubMember,
} from "../../domain/policies/club-lifecycle.policy";
import {
  CLUB_MEMBERSHIP_REPOSITORY,
  type IClubMembershipRepository,
  type ListClubActiveMembersFilter,
  type ListClubActiveMembersPageResult,
  type ListClubMembershipHistoryFilter,
  type ListClubMembershipHistoryPageResult,
  type ListOwnMembershipHistoryFilter,
  type ListOwnMembershipHistoryPageResult,
} from "../../domain/repositories/club-membership.repository.interface";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  type PrismaModelDelegate,
} from "./base-prisma.repository";
import {
  cancelPendingTransferIfProposedPlayerDeparts,
  lockClubRow,
  lockUserRowsSorted,
  mapClubMembershipEntity,
  mapClubPublicRef,
  mapClubStatus,
  mapClubUserPublicRef,
  mapMembershipRole,
  toPrismaMembershipStatus,
} from "./club-lifecycle-prisma.helper";

export { CLUB_MEMBERSHIP_REPOSITORY };

@Injectable()
export class PrismaClubMembershipRepository
  extends BasePrismaRepository<
    PrismaClubMembershipRecord,
    Prisma.ClubMembershipWhereUniqueInput,
    Prisma.ClubMembershipWhereInput,
    Prisma.ClubMembershipCreateInput,
    Prisma.ClubMembershipUpdateInput
  >
  implements IClubMembershipRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaClubMembershipRecord,
    Prisma.ClubMembershipWhereUniqueInput,
    Prisma.ClubMembershipWhereInput,
    Prisma.ClubMembershipCreateInput,
    Prisma.ClubMembershipUpdateInput
  > {
    return (tx ?? this.prisma).clubMembership;
  }

  async listActiveClubMembers(
    filter: ListClubActiveMembersFilter,
  ): Promise<ListClubActiveMembersPageResult> {
    const where: Prisma.ClubMembershipWhereInput = {
      clubId: filter.clubId,
      status: PrismaClubMembershipStatus.ACTIVE,
      ...(filter.role
        ? {
            role:
              filter.role === ClubMembershipRole.MANAGER
                ? PrismaClubMembershipRole.MANAGER
                : PrismaClubMembershipRole.PLAYER,
          }
        : {}),
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const club = await tx.club.findUnique({
        where: { id: filter.clubId },
        select: { id: true },
      });
      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      const [foundRows, count] = await Promise.all([
        tx.clubMembership.findMany({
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
                playerProfile: {
                  select: {
                    positions: {
                      orderBy: [{ isPrimary: "desc" }, { id: "asc" }],
                      select: {
                        isPrimary: true,
                        position: {
                          select: {
                            id: true,
                            name: true,
                            code: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: [{ role: "asc" }, { joinedAt: "asc" }, { id: "asc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubMembership.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        membershipId: row.id,
        userId: row.userId,
        role: mapMembershipRole(row.role),
        joinedAt: row.joinedAt,
        userName: row.user.profile?.userName ?? null,
        displayName: row.user.profile?.displayName ?? null,
        profileImageUrl: row.user.profile?.profileImage ?? null,
        positions:
          row.user.playerProfile?.positions.map((p) => ({
            positionId: p.position.id,
            name: p.position.name,
            code: p.position.code,
            isPrimary: p.isPrimary,
          })) ?? [],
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

  async findOwnActiveMembership(
    userId: string,
  ): Promise<OwnActiveMembershipRecord | null> {
    const row = await this.prisma.clubMembership.findFirst({
      where: {
        userId,
        status: PrismaClubMembershipStatus.ACTIVE,
      },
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
    });

    if (!row) {
      return null;
    }

    return {
      membership: mapClubMembershipEntity(row),
      club: mapClubPublicRef(row.club),
    };
  }

  async listOwnMembershipHistory(
    filter: ListOwnMembershipHistoryFilter,
  ): Promise<ListOwnMembershipHistoryPageResult> {
    const where: Prisma.ClubMembershipWhereInput = {
      userId: filter.userId,
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.clubMembership.findMany({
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
          orderBy: [{ joinedAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubMembership.count({ where }),
      ]);
      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        membership: mapClubMembershipEntity(row),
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

  async listClubMembershipHistory(
    filter: ListClubMembershipHistoryFilter,
  ): Promise<ListClubMembershipHistoryPageResult> {
    const where: Prisma.ClubMembershipWhereInput = {
      clubId: filter.clubId,
      ...(filter.status
        ? { status: toPrismaMembershipStatus(filter.status) }
        : {}),
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [club, activeManager] = await Promise.all([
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

      if (!activeManager) {
        throw new UnauthorizedClubActionException();
      }

      const [foundRows, count] = await Promise.all([
        tx.clubMembership.findMany({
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
          orderBy: [{ joinedAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.clubMembership.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    return {
      items: rows.map((row) => ({
        membership: mapClubMembershipEntity(row),
        member: mapClubUserPublicRef(row.user),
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

  async leaveClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<ClubMembershipEntity> {
    return await this.runInTransaction(async (tx) => {
      await lockClubRow(tx, input.clubId);
      await lockUserRowsSorted(tx, [input.userId]);

      const [club, activeMembership] = await Promise.all([
        tx.club.findUnique({
          where: { id: input.clubId },
          select: { status: true },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: input.clubId,
            userId: input.userId,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
        }),
      ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      assertCanLeaveClub({
        clubStatus: mapClubStatus(club.status),
        activeMembershipRole: activeMembership
          ? mapMembershipRole(activeMembership.role)
          : null,
      });

      const now = new Date();
      const updated = await tx.clubMembership.updateMany({
        where: {
          id: activeMembership!.id,
          clubId: input.clubId,
          userId: input.userId,
          role: PrismaClubMembershipRole.PLAYER,
          status: PrismaClubMembershipStatus.ACTIVE,
        },
        data: {
          status: PrismaClubMembershipStatus.LEFT,
          leftAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new InvalidClubStateException(
          "Membership state changed concurrently while leaving the club.",
        );
      }

      await cancelPendingTransferIfProposedPlayerDeparts(tx, {
        clubId: input.clubId,
        departingPlayerUserId: input.userId,
        now,
      });

      const refreshed = await tx.clubMembership.findUniqueOrThrow({
        where: { id: activeMembership!.id },
      });
      return mapClubMembershipEntity(refreshed);
    });
  }

  async removeClubMemberAtomic(input: {
    clubId: string;
    managerUserId: string;
    targetUserId: string;
    removalReason?: string;
  }): Promise<ClubMembershipEntity> {
    return await this.runInTransaction(async (tx) => {
      await lockClubRow(tx, input.clubId);
      await lockUserRowsSorted(tx, [input.managerUserId, input.targetUserId]);

      const [club, activeManagerMembership, targetActiveMembership] =
        await Promise.all([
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
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.targetUserId,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
          }),
        ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      assertCanRemoveClubMember({
        managerUserId: input.managerUserId,
        targetUserId: input.targetUserId,
        clubStatus: mapClubStatus(club.status),
        callerIsActiveManager: Boolean(activeManagerMembership),
        targetActiveRole: targetActiveMembership
          ? mapMembershipRole(targetActiveMembership.role)
          : null,
      });

      const now = new Date();
      const updated = await tx.clubMembership.updateMany({
        where: {
          id: targetActiveMembership!.id,
          clubId: input.clubId,
          userId: input.targetUserId,
          role: PrismaClubMembershipRole.PLAYER,
          status: PrismaClubMembershipStatus.ACTIVE,
        },
        data: {
          status: PrismaClubMembershipStatus.REMOVED,
          leftAt: now,
          removedBy: input.managerUserId,
          removalReason: input.removalReason ?? null,
        },
      });

      if (updated.count !== 1) {
        throw new InvalidClubStateException(
          "Membership state changed concurrently during member removal.",
        );
      }

      await cancelPendingTransferIfProposedPlayerDeparts(tx, {
        clubId: input.clubId,
        departingPlayerUserId: input.targetUserId,
        now,
      });

      const refreshed = await tx.clubMembership.findUniqueOrThrow({
        where: { id: targetActiveMembership!.id },
      });
      return mapClubMembershipEntity(refreshed);
    });
  }
}
