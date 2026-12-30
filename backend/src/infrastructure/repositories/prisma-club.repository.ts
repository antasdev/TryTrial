import { Injectable } from "@nestjs/common";
import {
  AccountStatus as PrismaAccountStatus,
  Club as PrismaClubRecord,
  ClubInvitationStatus as PrismaClubInvitationStatus,
  ClubJoinRequestStatus as PrismaClubJoinRequestStatus,
  ClubManagerTransferStatus as PrismaClubManagerTransferStatus,
  ClubMembership as PrismaClubMembershipRecord,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ClubStatus as PrismaClubStatus,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type {
  ClubDetailRecord,
  ClubEntity,
  ClubMembershipEntity,
  ClubSummaryRecord,
} from "../../domain/entities/club.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../domain/enums/club-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../domain/enums/manager-application-status.enum";
import {
  AccessTokenUnauthorizedException,
  ClubNameExistsInDistrictException,
  ManagerApprovalRequiredException,
  ResourceNotFoundException,
  UserAlreadyInClubException,
} from "../../domain/exceptions/domain.exception";
import {
  assertCanCreateClub,
  assertClubCanDeactivate,
  assertManagerCanEditActiveClub,
} from "../../domain/policies/club.policy";
import {
  CLUB_REPOSITORY,
  type CreateClubAtomicInput,
  type CreateClubAtomicResult,
  type DeactivateClubResult,
  type DiscoverClubsFilter,
  type DiscoverClubsPageResult,
  type IClubRepository,
  type UpdateClubOperationalFieldsInput,
  type UpdateClubOperationalFieldsResult,
} from "../../domain/repositories/club.repository.interface";
import {
  extractUniqueConstraintFields,
  isPrismaUniqueConstraintError,
} from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  type PrismaModelDelegate,
} from "./base-prisma.repository";

export { CLUB_REPOSITORY };

function mapAccountStatus(status: PrismaAccountStatus): AccountStatus {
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

function mapClubStatus(status: PrismaClubStatus): ClubStatus {
  switch (status) {
    case PrismaClubStatus.ACTIVE:
      return ClubStatus.ACTIVE;
    case PrismaClubStatus.INACTIVE:
      return ClubStatus.INACTIVE;
    case PrismaClubStatus.SUSPENDED:
      return ClubStatus.SUSPENDED;
  }
}

function mapMembershipRole(role: PrismaClubMembershipRole): ClubMembershipRole {
  return role === PrismaClubMembershipRole.MANAGER
    ? ClubMembershipRole.MANAGER
    : ClubMembershipRole.PLAYER;
}

function mapMembershipStatus(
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

function mapApplicationStatus(
  status: PrismaManagerApplicationStatus,
): ManagerApplicationStatus {
  switch (status) {
    case PrismaManagerApplicationStatus.PENDING:
      return ManagerApplicationStatus.PENDING;
    case PrismaManagerApplicationStatus.APPROVED:
      return ManagerApplicationStatus.APPROVED;
    case PrismaManagerApplicationStatus.REJECTED:
      return ManagerApplicationStatus.REJECTED;
  }
}

function mapClubEntity(record: PrismaClubRecord): ClubEntity {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    logoUrl: record.logoUrl,
    coverImageUrl: record.coverImageUrl,
    location: record.location,
    district: record.district as KeralaDistrict,
    contactEmail: record.contactEmail,
    contactPhone: record.contactPhone,
    createdBy: record.createdBy,
    status: mapClubStatus(record.status),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function mapMembershipEntity(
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

@Injectable()
export class PrismaClubRepository
  extends BasePrismaRepository<
    PrismaClubRecord,
    Prisma.ClubWhereUniqueInput,
    Prisma.ClubWhereInput,
    Prisma.ClubCreateInput,
    Prisma.ClubUpdateInput
  >
  implements IClubRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaClubRecord,
    Prisma.ClubWhereUniqueInput,
    Prisma.ClubWhereInput,
    Prisma.ClubCreateInput,
    Prisma.ClubUpdateInput
  > {
    return (tx ?? this.prisma).club;
  }

  async assertCanCreateClub(
    userId: string,
    applicationId: string,
  ): Promise<void> {
    await this.#assertCreationPreconditions(this.prisma, userId, applicationId);
  }

  async assertActiveManagerOfActiveClub(
    clubId: string,
    userId: string,
  ): Promise<void> {
    const [club, activeMembership] = await Promise.all([
      this.prisma.club.findUnique({
        where: { id: clubId },
        select: { status: true },
      }),
      this.prisma.clubMembership.findFirst({
        where: {
          clubId,
          userId,
          role: PrismaClubMembershipRole.MANAGER,
          status: PrismaClubMembershipStatus.ACTIVE,
        },
        select: { id: true },
      }),
    ]);

    if (!club) {
      throw new ResourceNotFoundException("Club was not found.");
    }

    assertManagerCanEditActiveClub({
      clubStatus: mapClubStatus(club.status),
      hasActiveManagerMembership: Boolean(activeMembership),
    });
  }

  async createClubAtomic(
    input: CreateClubAtomicInput,
  ): Promise<CreateClubAtomicResult> {
    try {
      return await this.runInTransaction(async (tx) => {
        // Serialize concurrent club creations for the same user.
        await tx.$executeRaw(
          Prisma.sql`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR UPDATE`,
        );

        await this.#assertCreationPreconditions(
          tx,
          input.userId,
          input.applicationId,
        );

        const createdClub = await tx.club.create({
          data: {
            name: input.name,
            description: input.description,
            logoUrl: input.logoUrl,
            coverImageUrl: input.coverImageUrl,
            location: input.location,
            district: input.district,
            contactEmail: input.contactEmail,
            contactPhone: input.contactPhone,
            createdBy: input.userId,
            status: PrismaClubStatus.ACTIVE,
          },
        });

        const createdMembership = await tx.clubMembership.create({
          data: {
            clubId: createdClub.id,
            userId: input.userId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
        });

        const linked = await tx.managerApplication.updateMany({
          where: {
            id: input.applicationId,
            userId: input.userId,
            status: PrismaManagerApplicationStatus.APPROVED,
            clubId: null,
          },
          data: {
            clubId: createdClub.id,
          },
        });

        if (linked.count !== 1) {
          throw new ManagerApprovalRequiredException();
        }

        return {
          club: mapClubEntity(createdClub),
          membership: mapMembershipEntity(createdMembership),
        };
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some(
            (field) =>
              field.includes("clubs_name_district_key") ||
              field === "name" ||
              field === "district",
          )
        ) {
          throw new ClubNameExistsInDistrictException();
        }

        if (
          fields.some(
            (field) =>
              field.includes("club_memberships_one_active_per_user_idx") ||
              field === "user_id" ||
              field === "userId",
          )
        ) {
          throw new UserAlreadyInClubException();
        }

        if (
          fields.some((field) =>
            field.includes("manager_applications_one_club_per_application_idx"),
          )
        ) {
          throw new ManagerApprovalRequiredException();
        }
      }

      throw error;
    }
  }

  async listActiveClubs(
    filter: DiscoverClubsFilter,
  ): Promise<DiscoverClubsPageResult> {
    const where: Prisma.ClubWhereInput = {
      status: PrismaClubStatus.ACTIVE,
      ...(filter.district ? { district: filter.district } : {}),
      ...(filter.q
        ? {
            name: {
              contains: filter.q,
              mode: "insensitive",
            },
          }
        : {}),
    };

    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.club.findMany({
          where,
          select: {
            id: true,
            name: true,
            description: true,
            logoUrl: true,
            coverImageUrl: true,
            location: true,
            district: true,
            status: true,
            createdAt: true,
            _count: {
              select: {
                memberships: {
                  where: {
                    status: PrismaClubMembershipStatus.ACTIVE,
                  },
                },
              },
            },
          },
          orderBy: [{ [filter.sortBy]: filter.sortOrder }, { id: filter.sortOrder }],
          skip,
          take: filter.limit,
        }),
        tx.club.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    const items: ClubSummaryRecord[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      logoUrl: row.logoUrl,
      coverImageUrl: row.coverImageUrl,
      location: row.location,
      district: row.district as KeralaDistrict,
      status: mapClubStatus(row.status),
      activeMemberCount: row._count.memberships,
      createdAt: row.createdAt,
    }));

    return {
      items,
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

  async findClubDetailById(clubId: string): Promise<ClubDetailRecord | null> {
    return await this.#fetchClubDetail(this.prisma, clubId);
  }

  async updateClubOperationalFields(
    input: UpdateClubOperationalFieldsInput,
  ): Promise<UpdateClubOperationalFieldsResult> {
    return await this.runInTransaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT id FROM clubs WHERE id = ${input.clubId}::uuid FOR UPDATE`,
      );

      const [existingClub, activeMembership] = await Promise.all([
        tx.club.findUnique({
          where: { id: input.clubId },
          select: {
            id: true,
            status: true,
            logoUrl: true,
            coverImageUrl: true,
          },
        }),
        tx.clubMembership.findFirst({
          where: {
            clubId: input.clubId,
            userId: input.userId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
      ]);

      if (!existingClub) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      assertManagerCanEditActiveClub({
        clubStatus: mapClubStatus(existingClub.status),
        hasActiveManagerMembership: Boolean(activeMembership),
      });

      await tx.club.update({
        where: { id: input.clubId },
        data: {
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.contactEmail !== undefined
            ? { contactEmail: input.contactEmail }
            : {}),
          ...(input.contactPhone !== undefined
            ? { contactPhone: input.contactPhone }
            : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
          ...(input.coverImageUrl !== undefined
            ? { coverImageUrl: input.coverImageUrl }
            : {}),
        },
      });

      const detail = await this.#fetchClubDetail(tx, input.clubId);
      if (!detail) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      return {
        detail,
        previousLogoUrl: existingClub.logoUrl,
        previousCoverImageUrl: existingClub.coverImageUrl,
      };
    });
  }

  async deactivateClubAtomic(input: {
    clubId: string;
    userId: string;
  }): Promise<DeactivateClubResult> {
    return await this.runInTransaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT id FROM clubs WHERE id = ${input.clubId}::uuid FOR UPDATE`,
      );

      const club = await tx.club.findUnique({
        where: { id: input.clubId },
        select: { id: true, status: true },
      });

      if (!club) {
        throw new ResourceNotFoundException("Club was not found.");
      }

      const [managerMemberships, activePlayerCount] = await Promise.all([
        tx.clubMembership.findMany({
          where: {
            clubId: input.clubId,
            userId: input.userId,
            role: PrismaClubMembershipRole.MANAGER,
          },
          select: { id: true, status: true },
        }),
        tx.clubMembership.count({
          where: {
            clubId: input.clubId,
            role: PrismaClubMembershipRole.PLAYER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
        }),
      ]);

      const activeManagerMembership = managerMemberships.find(
        (m) => m.status === PrismaClubMembershipStatus.ACTIVE,
      );

      assertClubCanDeactivate({
        clubStatus: mapClubStatus(club.status),
        hasActiveManagerMembership: Boolean(activeManagerMembership),
        hadManagerMembershipHistory: managerMemberships.length > 0,
        activePlayerCount,
      });

      const now = new Date();

      await tx.clubMembership.updateMany({
        where: {
          id: activeManagerMembership!.id,
          status: PrismaClubMembershipStatus.ACTIVE,
        },
        data: {
          status: PrismaClubMembershipStatus.LEFT,
          leftAt: now,
        },
      });

      const [cancelledInvites, cancelledJoinRequests, cancelledTransfers] =
        await Promise.all([
          tx.clubInvitation.updateMany({
            where: {
              clubId: input.clubId,
              status: PrismaClubInvitationStatus.PENDING,
            },
            data: {
              status: PrismaClubInvitationStatus.CANCELLED,
              respondedAt: now,
            },
          }),
          tx.clubJoinRequest.updateMany({
            where: {
              clubId: input.clubId,
              status: PrismaClubJoinRequestStatus.PENDING,
            },
            data: {
              status: PrismaClubJoinRequestStatus.CANCELLED,
              reviewedAt: now,
            },
          }),
          tx.clubManagerTransfer.updateMany({
            where: {
              clubId: input.clubId,
              status: PrismaClubManagerTransferStatus.PENDING,
            },
            data: {
              status: PrismaClubManagerTransferStatus.CANCELLED,
              respondedAt: now,
            },
          }),
        ]);

      await tx.club.update({
        where: { id: input.clubId },
        data: {
          status: PrismaClubStatus.INACTIVE,
        },
      });

      return {
        clubId: input.clubId,
        status: "INACTIVE",
        managerMembershipStatus: "LEFT",
        cancelledInvitationsCount: cancelledInvites.count,
        cancelledJoinRequestsCount: cancelledJoinRequests.count,
        cancelledManagerTransfersCount: cancelledTransfers.count,
        nameDistrictReserved: true,
      };
    });
  }

  async #assertCreationPreconditions(
    client: PrismaService | Prisma.TransactionClient,
    userId: string,
    applicationId: string,
  ): Promise<void> {
    const [user, activeMembership, application] = await Promise.all([
      client.user.findUnique({
        where: { id: userId },
        select: { status: true, erasureCompletedAt: true },
      }),
      client.clubMembership.findFirst({
        where: {
          userId,
          status: PrismaClubMembershipStatus.ACTIVE,
        },
        select: { id: true },
      }),
      client.managerApplication.findUnique({
        where: { id: applicationId },
        select: { userId: true, status: true, clubId: true },
      }),
    ]);

    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    assertCanCreateClub({
      accountStatus: mapAccountStatus(user.status),
      erasureCompletedAt: user.erasureCompletedAt,
      hasActiveClubMembership: Boolean(activeMembership),
      application: application
        ? {
            userId: application.userId,
            status: mapApplicationStatus(application.status),
            clubId: application.clubId,
          }
        : null,
      callerUserId: userId,
    });
  }

  async #fetchClubDetail(
    client: PrismaService | Prisma.TransactionClient,
    clubId: string,
  ): Promise<ClubDetailRecord | null> {
    const row = await client.club.findUnique({
      where: { id: clubId },
      select: {
        id: true,
        name: true,
        description: true,
        logoUrl: true,
        coverImageUrl: true,
        location: true,
        district: true,
        contactEmail: true,
        contactPhone: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            memberships: {
              where: {
                status: PrismaClubMembershipStatus.ACTIVE,
              },
            },
          },
        },
        memberships: {
          where: {
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          take: 1,
          select: {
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
        },
      },
    });

    if (!row) {
      return null;
    }

    const activeManager = row.memberships[0];

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      logoUrl: row.logoUrl,
      coverImageUrl: row.coverImageUrl,
      location: row.location,
      district: row.district as KeralaDistrict,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      status: mapClubStatus(row.status),
      activeMemberCount: row._count.memberships,
      manager: activeManager
        ? {
            userId: activeManager.user.id,
            userName: activeManager.user.profile?.userName ?? null,
            displayName: activeManager.user.profile?.displayName ?? null,
            profileImageUrl: activeManager.user.profile?.profileImage ?? null,
          }
        : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
