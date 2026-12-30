import { Injectable } from "@nestjs/common";
import {
  ClubManagerTransfer as PrismaClubManagerTransferRecord,
  ClubManagerTransferStatus as PrismaClubManagerTransferStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type {
  ClubManagerTransferDetailRecord,
  ClubManagerTransferEntity,
} from "../../domain/entities/club-lifecycle.entity";
import {
  ForbiddenActionException,
  InvalidTransferStateException,
  PendingTransferExistsException,
  ResourceNotFoundException,
  TransferExpiredException,
  UnauthorizedClubActionException,
} from "../../domain/exceptions/domain.exception";
import {
  assertCanCompleteManagerTransfer,
  assertCanInitiateManagerTransfer,
  computeManagerTransferExpiresAt,
  isTimestampExpired,
} from "../../domain/policies/club-lifecycle.policy";
import {
  type AcceptClubManagerTransferResult,
  CLUB_MANAGER_TRANSFER_REPOSITORY,
  type IClubManagerTransferRepository,
} from "../../domain/repositories/club-manager-transfer.repository.interface";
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
  expireStaleTransfers,
  hasMutualUserBlock,
  lockClubRow,
  lockUserRowsSorted,
  mapAccountStatus,
  mapClubManagerTransferEntity,
  mapClubManagerTransferStatus,
  mapClubMembershipEntity,
  mapClubPublicRef,
  mapClubStatus,
  mapClubUserPublicRef,
  mapMembershipRole,
} from "./club-lifecycle-prisma.helper";

export { CLUB_MANAGER_TRANSFER_REPOSITORY };

@Injectable()
export class PrismaClubManagerTransferRepository
  extends BasePrismaRepository<
    PrismaClubManagerTransferRecord,
    Prisma.ClubManagerTransferWhereUniqueInput,
    Prisma.ClubManagerTransferWhereInput,
    Prisma.ClubManagerTransferCreateInput,
    Prisma.ClubManagerTransferUpdateInput
  >
  implements IClubManagerTransferRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaClubManagerTransferRecord,
    Prisma.ClubManagerTransferWhereUniqueInput,
    Prisma.ClubManagerTransferWhereInput,
    Prisma.ClubManagerTransferCreateInput,
    Prisma.ClubManagerTransferUpdateInput
  > {
    return (tx ?? this.prisma).clubManagerTransfer;
  }

  async initiateTransfer(input: {
    clubId: string;
    currentManagerId: string;
    newManagerId: string;
  }): Promise<ClubManagerTransferEntity> {
    try {
      return await this.runInTransaction(async (tx) => {
        await lockClubRow(tx, input.clubId);
        await lockUserRowsSorted(tx, [
          input.currentManagerId,
          input.newManagerId,
        ]);

        const now = new Date();
        await expireStaleTransfers(tx, { clubId: input.clubId }, now);

        const [
          club,
          activeManagerMembership,
          targetUser,
          targetClubMembership,
          targetManagesAnotherClub,
          mutualBlock,
          pendingTransfer,
        ] = await Promise.all([
          tx.club.findUnique({
            where: { id: input.clubId },
            select: { status: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.currentManagerId,
              role: PrismaClubMembershipRole.MANAGER,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
            select: { id: true },
          }),
          tx.user.findUnique({
            where: { id: input.newManagerId },
            select: { status: true, erasureCompletedAt: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              clubId: input.clubId,
              userId: input.newManagerId,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
            select: { role: true },
          }),
          tx.clubMembership.findFirst({
            where: {
              userId: input.newManagerId,
              clubId: { not: input.clubId },
              role: PrismaClubMembershipRole.MANAGER,
              status: PrismaClubMembershipStatus.ACTIVE,
            },
            select: { id: true },
          }),
          hasMutualUserBlock(tx, input.currentManagerId, input.newManagerId),
          tx.clubManagerTransfer.findFirst({
            where: {
              clubId: input.clubId,
              status: PrismaClubManagerTransferStatus.PENDING,
            },
            select: { id: true },
          }),
        ]);

        if (!club) {
          throw new ResourceNotFoundException("Club was not found.");
        }

        assertCanInitiateManagerTransfer({
          managerUserId: input.currentManagerId,
          newManagerId: input.newManagerId,
          clubStatus: mapClubStatus(club.status),
          callerIsActiveManager: Boolean(activeManagerMembership),
          targetAccount: targetUser
            ? {
                status: mapAccountStatus(targetUser.status),
                erasureCompletedAt: targetUser.erasureCompletedAt,
              }
            : null,
          targetActiveMembershipInClub: targetClubMembership
            ? mapMembershipRole(targetClubMembership.role)
            : null,
          targetManagesAnotherClub: Boolean(targetManagesAnotherClub),
          hasMutualBlock: mutualBlock,
          hasPendingTransfer: Boolean(pendingTransfer),
        });

        const created = await tx.clubManagerTransfer.create({
          data: {
            clubId: input.clubId,
            currentManagerId: input.currentManagerId,
            newManagerId: input.newManagerId,
            status: PrismaClubManagerTransferStatus.PENDING,
            requestedAt: now,
            expiresAt: computeManagerTransferExpiresAt(now),
          },
        });

        return mapClubManagerTransferEntity(created);
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some((f) =>
            f.includes("club_manager_transfers_one_pending_per_club_idx"),
          )
        ) {
          throw new PendingTransferExistsException();
        }
      }
      throw error;
    }
  }

  async findCurrentTransfer(input: {
    clubId: string;
    requesterUserId: string;
  }): Promise<ClubManagerTransferDetailRecord> {
    const now = new Date();

    return await this.runInTransaction(async (tx) => {
      const club = await tx.club.findUnique({
        where: { id: input.clubId },
        select: {
          id: true,
          name: true,
          district: true,
          logoUrl: true,
          status: true,
        },
      });
      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      await expireStaleTransfers(tx, { clubId: input.clubId }, now);

      const [activeManagerMembership, latestTransfer] = await Promise.all([
        tx.clubMembership.findFirst({
          where: {
            clubId: input.clubId,
            userId: input.requesterUserId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
        tx.clubManagerTransfer.findFirst({
          where: { clubId: input.clubId },
          include: {
            currentManager: {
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
            newManager: {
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
          orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        }),
      ]);

      if (!latestTransfer) {
        if (!activeManagerMembership) {
          throw new UnauthorizedClubActionException();
        }
        throw new ResourceNotFoundException(
          "No manager transfer request found for this club.",
        );
      }

      const isAuthorized =
        Boolean(activeManagerMembership) ||
        latestTransfer.newManagerId === input.requesterUserId;
      if (!isAuthorized) {
        throw new ForbiddenActionException(
          "Only the club manager or proposed manager may inspect this transfer.",
        );
      }

      return {
        transfer: mapClubManagerTransferEntity(latestTransfer),
        club: mapClubPublicRef(club),
        currentManager: mapClubUserPublicRef(latestTransfer.currentManager),
        newManager: mapClubUserPublicRef(latestTransfer.newManager),
      };
    });
  }

  async acceptTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<AcceptClubManagerTransferResult> {
    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "ACCEPTED"; data: AcceptClubManagerTransferResult };

    const outcome = await this.runInTransaction<Outcome>(async (tx) => {
      await lockClubRow(tx, input.clubId);

      const now = new Date();
      const [club, transfer] = await Promise.all([
        tx.club.findUnique({
          where: { id: input.clubId },
          select: { status: true },
        }),
        tx.clubManagerTransfer.findFirst({
          where: { id: input.transferId, clubId: input.clubId },
        }),
      ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }
      if (!transfer) {
        throw new ResourceNotFoundException("Manager transfer was not found.");
      }
      if (transfer.newManagerId !== input.userId) {
        throw new ForbiddenActionException(
          "Only the proposed new manager may respond to this transfer request.",
        );
      }

      if (
        transfer.status === PrismaClubManagerTransferStatus.PENDING &&
        isTimestampExpired(transfer.expiresAt, now)
      ) {
        await tx.clubManagerTransfer.updateMany({
          where: {
            id: transfer.id,
            status: PrismaClubManagerTransferStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: PrismaClubManagerTransferStatus.EXPIRED,
            respondedAt: now,
          },
        });
        return { kind: "EXPIRED" };
      }

      if (transfer.status === PrismaClubManagerTransferStatus.EXPIRED) {
        return { kind: "EXPIRED" };
      }

      await lockUserRowsSorted(tx, [
        transfer.currentManagerId,
        transfer.newManagerId,
      ]);

      const [
        currentManagerAccount,
        newManagerAccount,
        currentManagerMembership,
        newManagerMembership,
        newManagerOtherActiveClub,
        mutualBlock,
      ] = await Promise.all([
        tx.user.findUnique({
          where: { id: transfer.currentManagerId },
          select: { status: true, erasureCompletedAt: true },
        }),
        tx.user.findUnique({
          where: { id: transfer.newManagerId },
          select: { status: true, erasureCompletedAt: true },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: input.clubId,
            userId: transfer.currentManagerId,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: input.clubId,
            userId: transfer.newManagerId,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
        }),
        tx.clubMembership.findFirst({
          where: {
            userId: transfer.newManagerId,
            clubId: { not: input.clubId },
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
        hasMutualUserBlock(tx, transfer.currentManagerId, transfer.newManagerId),
      ]);

      assertCanCompleteManagerTransfer({
        callerUserId: input.userId,
        transferNewManagerId: transfer.newManagerId,
        transferCurrentManagerId: transfer.currentManagerId,
        transferStatus: mapClubManagerTransferStatus(transfer.status),
        clubStatus: mapClubStatus(club.status),
        currentManagerActiveRole: currentManagerMembership
          ? mapMembershipRole(currentManagerMembership.role)
          : null,
        newManagerActiveRole: newManagerMembership
          ? mapMembershipRole(newManagerMembership.role)
          : null,
        currentManagerAccount: currentManagerAccount
          ? {
              status: mapAccountStatus(currentManagerAccount.status),
              erasureCompletedAt: currentManagerAccount.erasureCompletedAt,
            }
          : null,
        newManagerAccount: newManagerAccount
          ? {
              status: mapAccountStatus(newManagerAccount.status),
              erasureCompletedAt: newManagerAccount.erasureCompletedAt,
            }
          : null,
        newManagerHasOtherActiveClub: Boolean(newManagerOtherActiveClub),
        hasMutualBlock: mutualBlock,
      });

      const updatedTransferCount = await tx.clubManagerTransfer.updateMany({
        where: {
          id: transfer.id,
          clubId: input.clubId,
          newManagerId: input.userId,
          status: PrismaClubManagerTransferStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PrismaClubManagerTransferStatus.ACCEPTED,
          respondedAt: now,
          completedAt: now,
        },
      });

      if (updatedTransferCount.count !== 1) {
        throw new InvalidTransferStateException();
      }

      // CRITICAL: Demote previous manager FIRST so the non-deferrable partial unique
      // index `club_memberships_one_active_manager_per_club_idx` is satisfied before promoting.
      const demotedPreviousManager = await tx.clubMembership.update({
        where: { id: currentManagerMembership!.id },
        data: { role: PrismaClubMembershipRole.PLAYER },
      });

      const promotedNewManager = await tx.clubMembership.update({
        where: { id: newManagerMembership!.id },
        data: { role: PrismaClubMembershipRole.MANAGER },
      });

      const acceptedTransfer = await tx.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });

      return {
        kind: "ACCEPTED",
        data: {
          transfer: mapClubManagerTransferEntity(acceptedTransfer),
          newManagerMembership: mapClubMembershipEntity(promotedNewManager),
          previousManagerMembership: mapClubMembershipEntity(
            demotedPreviousManager,
          ),
        },
      };
    });

    if (outcome.kind === "EXPIRED") {
      throw new TransferExpiredException();
    }

    return outcome.data;
  }

  async rejectTransfer(input: {
    clubId: string;
    transferId: string;
    userId: string;
  }): Promise<ClubManagerTransferEntity> {
    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "REJECTED"; data: ClubManagerTransferEntity };

    const outcome = await this.runInTransaction<Outcome>(async (tx) => {
      await lockClubRow(tx, input.clubId);

      const now = new Date();
      const transfer = await tx.clubManagerTransfer.findFirst({
        where: { id: input.transferId, clubId: input.clubId },
      });
      if (!transfer) {
        throw new ResourceNotFoundException("Manager transfer was not found.");
      }

      if (transfer.newManagerId !== input.userId) {
        throw new ForbiddenActionException(
          "Only the proposed new manager may reject this transfer request.",
        );
      }

      if (
        transfer.status === PrismaClubManagerTransferStatus.PENDING &&
        isTimestampExpired(transfer.expiresAt, now)
      ) {
        await tx.clubManagerTransfer.updateMany({
          where: {
            id: transfer.id,
            status: PrismaClubManagerTransferStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: PrismaClubManagerTransferStatus.EXPIRED,
            respondedAt: now,
          },
        });
        return { kind: "EXPIRED" };
      }

      if (transfer.status === PrismaClubManagerTransferStatus.EXPIRED) {
        return { kind: "EXPIRED" };
      }

      if (transfer.status !== PrismaClubManagerTransferStatus.PENDING) {
        throw new InvalidTransferStateException();
      }

      const updated = await tx.clubManagerTransfer.updateMany({
        where: {
          id: transfer.id,
          clubId: input.clubId,
          newManagerId: input.userId,
          status: PrismaClubManagerTransferStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PrismaClubManagerTransferStatus.REJECTED,
          respondedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new InvalidTransferStateException();
      }

      const refreshed = await tx.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });

      return {
        kind: "REJECTED",
        data: mapClubManagerTransferEntity(refreshed),
      };
    });

    if (outcome.kind === "EXPIRED") {
      throw new TransferExpiredException();
    }

    return outcome.data;
  }

  async cancelTransfer(input: {
    clubId: string;
    transferId: string;
    managerUserId: string;
  }): Promise<ClubManagerTransferEntity> {
    type Outcome =
      | { kind: "EXPIRED" }
      | { kind: "CANCELLED"; data: ClubManagerTransferEntity };

    const outcome = await this.runInTransaction<Outcome>(async (tx) => {
      await lockClubRow(tx, input.clubId);

      const now = new Date();
      const [club, activeManagerMembership, transfer] = await Promise.all([
        tx.club.findUnique({
          where: { id: input.clubId },
          select: { id: true },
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
        tx.clubManagerTransfer.findFirst({
          where: { id: input.transferId, clubId: input.clubId },
        }),
      ]);

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      if (!activeManagerMembership) {
        throw new UnauthorizedClubActionException();
      }

      if (!transfer) {
        throw new ResourceNotFoundException("Manager transfer was not found.");
      }

      if (
        transfer.status === PrismaClubManagerTransferStatus.PENDING &&
        isTimestampExpired(transfer.expiresAt, now)
      ) {
        await tx.clubManagerTransfer.updateMany({
          where: {
            id: transfer.id,
            status: PrismaClubManagerTransferStatus.PENDING,
            expiresAt: { lte: now },
          },
          data: {
            status: PrismaClubManagerTransferStatus.EXPIRED,
            respondedAt: now,
          },
        });
        return { kind: "EXPIRED" };
      }

      if (transfer.status === PrismaClubManagerTransferStatus.EXPIRED) {
        return { kind: "EXPIRED" };
      }

      if (transfer.status !== PrismaClubManagerTransferStatus.PENDING) {
        throw new InvalidTransferStateException();
      }

      const updated = await tx.clubManagerTransfer.updateMany({
        where: {
          id: transfer.id,
          clubId: input.clubId,
          status: PrismaClubManagerTransferStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: PrismaClubManagerTransferStatus.CANCELLED,
          respondedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new InvalidTransferStateException();
      }

      const refreshed = await tx.clubManagerTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
      });

      return {
        kind: "CANCELLED",
        data: mapClubManagerTransferEntity(refreshed),
      };
    });

    if (outcome.kind === "EXPIRED") {
      throw new TransferExpiredException();
    }

    return outcome.data;
  }
}
