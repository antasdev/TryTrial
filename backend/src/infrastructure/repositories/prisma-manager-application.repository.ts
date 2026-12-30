import { Injectable } from "@nestjs/common";
import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  ClubMembershipStatus as PrismaClubMembershipStatus,
  ManagerApplication as PrismaManagerApplicationRecord,
  ManagerApplicationStatus as PrismaManagerApplicationStatus,
  Prisma,
} from "../../../generated/prisma/client";
import type {
  ManagerApplicationAdminDetail,
  ManagerApplicationAdminSummary,
  ManagerApplicationEntity,
} from "../../domain/entities/manager-application.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../domain/enums/manager-application-status.enum";
import {
  AccessTokenUnauthorizedException,
  InvalidApplicationStateException,
  ManagerApplicationPendingException,
  ResourceNotFoundException,
} from "../../domain/exceptions/domain.exception";
import { assertUserCanSubmitManagerApplication } from "../../domain/policies/manager-application.policy";
import {
  type AdminListManagerApplicationsFilter,
  type AdminListManagerApplicationsPageResult,
  type ApproveManagerApplicationInput,
  type CreateManagerApplicationInput,
  type IManagerApplicationRepository,
  MANAGER_APPLICATION_REPOSITORY,
  type RejectManagerApplicationInput,
} from "../../domain/repositories/manager-application.repository.interface";
import {
  extractUniqueConstraintFields,
  isPrismaUniqueConstraintError,
} from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  type PrismaModelDelegate,
} from "./base-prisma.repository";

export { MANAGER_APPLICATION_REPOSITORY };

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

function toPrismaApplicationStatus(
  status: ManagerApplicationStatus,
): PrismaManagerApplicationStatus {
  switch (status) {
    case ManagerApplicationStatus.PENDING:
      return PrismaManagerApplicationStatus.PENDING;
    case ManagerApplicationStatus.APPROVED:
      return PrismaManagerApplicationStatus.APPROVED;
    case ManagerApplicationStatus.REJECTED:
      return PrismaManagerApplicationStatus.REJECTED;
  }
}

function mapApplicationEntity(
  record: PrismaManagerApplicationRecord,
): ManagerApplicationEntity {
  return {
    id: record.id,
    userId: record.userId,
    reason: record.reason,
    proofDocumentUrl: record.proofDocumentUrl,
    proposedClubName: record.proposedClubName,
    proposedDescription: record.proposedDescription,
    proposedLocation: record.proposedLocation,
    proposedDistrict: record.proposedDistrict as KeralaDistrict,
    proposedContactEmail: record.proposedContactEmail,
    proposedContactPhone: record.proposedContactPhone,
    proposedLogoUrl: record.proposedLogoUrl,
    proposedCoverImageUrl: record.proposedCoverImageUrl,
    status: mapApplicationStatus(record.status),
    reviewedBy: record.reviewedBy,
    reviewedAt: record.reviewedAt,
    rejectionReason: record.rejectionReason,
    clubId: record.clubId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

@Injectable()
export class PrismaManagerApplicationRepository
  extends BasePrismaRepository<
    PrismaManagerApplicationRecord,
    Prisma.ManagerApplicationWhereUniqueInput,
    Prisma.ManagerApplicationWhereInput,
    Prisma.ManagerApplicationCreateInput,
    Prisma.ManagerApplicationUpdateInput
  >
  implements IManagerApplicationRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaManagerApplicationRecord,
    Prisma.ManagerApplicationWhereUniqueInput,
    Prisma.ManagerApplicationWhereInput,
    Prisma.ManagerApplicationCreateInput,
    Prisma.ManagerApplicationUpdateInput
  > {
    return (tx ?? this.prisma).managerApplication;
  }

  async assertSubmissionEligible(userId: string): Promise<void> {
    await this.#assertEligibility(this.prisma, userId);
  }

  async createApplicationAtomic(
    input: CreateManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    try {
      return await this.runInTransaction(async (tx) => {
        // Lock the applicant's user row to serialize concurrent submissions by the same user.
        await tx.$executeRaw(
          Prisma.sql`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR UPDATE`,
        );

        await this.#assertEligibility(tx, input.userId);

        const created = await tx.managerApplication.create({
          data: {
            userId: input.userId,
            reason: input.reason,
            proofDocumentUrl: input.proofDocumentUrl,
            proposedClubName: input.proposedClubName,
            proposedDescription: input.proposedDescription,
            proposedLocation: input.proposedLocation,
            proposedDistrict: input.proposedDistrict,
            proposedContactEmail: input.proposedContactEmail,
            proposedContactPhone: input.proposedContactPhone,
            proposedLogoUrl: input.proposedLogoUrl,
            proposedCoverImageUrl: input.proposedCoverImageUrl,
            status: PrismaManagerApplicationStatus.PENDING,
          },
        });

        return mapApplicationEntity(created);
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const fields = extractUniqueConstraintFields(error);
        if (
          fields.some(
            (field) =>
              field.includes("manager_applications_one_pending_per_user_idx") ||
              field === "user_id" ||
              field === "userId",
          )
        ) {
          throw new ManagerApplicationPendingException();
        }
      }

      throw error;
    }
  }

  async listByUserId(userId: string): Promise<ManagerApplicationEntity[]> {
    const records = await this.prisma.managerApplication.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });

    return records.map(mapApplicationEntity);
  }

  async findById(
    applicationId: string,
  ): Promise<ManagerApplicationEntity | null> {
    const record = await this.prisma.managerApplication.findUnique({
      where: { id: applicationId },
    });

    return record ? mapApplicationEntity(record) : null;
  }

  async listForAdmin(
    filter: AdminListManagerApplicationsFilter,
  ): Promise<AdminListManagerApplicationsPageResult> {
    const where: Prisma.ManagerApplicationWhereInput = {};

    if (filter.status) {
      where.status = toPrismaApplicationStatus(filter.status);
    }

    if (filter.q && filter.q.length > 0) {
      where.OR = [
        { proposedClubName: { contains: filter.q, mode: "insensitive" } },
        { proposedLocation: { contains: filter.q, mode: "insensitive" } },
        { proposedDistrict: { contains: filter.q, mode: "insensitive" } },
        {
          applicant: {
            is: {
              email: { contains: filter.q, mode: "insensitive" },
            },
          },
        },
        {
          applicant: {
            is: {
              profile: {
                is: {
                  userName: { contains: filter.q, mode: "insensitive" },
                },
              },
            },
          },
        },
        {
          applicant: {
            is: {
              profile: {
                is: {
                  displayName: { contains: filter.q, mode: "insensitive" },
                },
              },
            },
          },
        },
      ];
    }

    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.managerApplication.findMany({
          where,
          select: {
            id: true,
            status: true,
            proposedClubName: true,
            proposedLocation: true,
            proposedDistrict: true,
            createdAt: true,
            reviewedAt: true,
            applicant: {
              select: {
                id: true,
                profile: {
                  select: {
                    userName: true,
                    displayName: true,
                  },
                },
              },
            },
          },
          orderBy: [{ createdAt: filter.sortOrder }, { id: filter.sortOrder }],
          skip,
          take: filter.limit,
        }),
        tx.managerApplication.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / filter.limit);

    const items: ManagerApplicationAdminSummary[] = rows.map((row) => ({
      id: row.id,
      status: mapApplicationStatus(row.status),
      proposedClubName: row.proposedClubName,
      proposedLocation: row.proposedLocation,
      proposedDistrict: row.proposedDistrict as KeralaDistrict,
      createdAt: row.createdAt,
      reviewedAt: row.reviewedAt,
      applicant: {
        userId: row.applicant.id,
        userName: row.applicant.profile?.userName ?? null,
        displayName: row.applicant.profile?.displayName ?? null,
      },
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

  async findAdminDetailById(
    applicationId: string,
  ): Promise<ManagerApplicationAdminDetail | null> {
    const record = await this.prisma.managerApplication.findUnique({
      where: { id: applicationId },
      include: {
        applicant: {
          select: {
            id: true,
            email: true,
            status: true,
            profile: {
              select: {
                userName: true,
                displayName: true,
              },
            },
          },
        },
      },
    });

    if (!record) {
      return null;
    }

    return {
      id: record.id,
      userId: record.userId,
      status: mapApplicationStatus(record.status),
      reason: record.reason,
      proofDocumentUrl: record.proofDocumentUrl,
      proposedClubName: record.proposedClubName,
      proposedDescription: record.proposedDescription,
      proposedLocation: record.proposedLocation,
      proposedDistrict: record.proposedDistrict as KeralaDistrict,
      proposedContactEmail: record.proposedContactEmail,
      proposedContactPhone: record.proposedContactPhone,
      proposedLogoUrl: record.proposedLogoUrl,
      proposedCoverImageUrl: record.proposedCoverImageUrl,
      reviewedBy: record.reviewedBy,
      reviewedAt: record.reviewedAt,
      rejectionReason: record.rejectionReason,
      clubId: record.clubId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      applicant: {
        userId: record.applicant.id,
        email: record.applicant.email,
        userName: record.applicant.profile?.userName ?? null,
        displayName: record.applicant.profile?.displayName ?? null,
        status: mapAccountStatus(record.applicant.status),
      },
    };
  }

  async approveApplication(
    input: ApproveManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    return await this.#transitionPendingApplication(input.applicationId, {
      status: PrismaManagerApplicationStatus.APPROVED,
      reviewedBy: input.adminUserId,
      reviewedAt: new Date(),
      rejectionReason: null,
    });
  }

  async rejectApplication(
    input: RejectManagerApplicationInput,
  ): Promise<ManagerApplicationEntity> {
    return await this.#transitionPendingApplication(input.applicationId, {
      status: PrismaManagerApplicationStatus.REJECTED,
      reviewedBy: input.adminUserId,
      reviewedAt: new Date(),
      rejectionReason: input.rejectionReason,
    });
  }

  async #transitionPendingApplication(
    applicationId: string,
    data: {
      status: PrismaManagerApplicationStatus;
      reviewedBy: string;
      reviewedAt: Date;
      rejectionReason: string | null;
    },
  ): Promise<ManagerApplicationEntity> {
    return await this.runInTransaction(async (tx) => {
      const result = await tx.managerApplication.updateMany({
        where: {
          id: applicationId,
          status: PrismaManagerApplicationStatus.PENDING,
        },
        data,
      });

      if (result.count === 1) {
        const updated = await tx.managerApplication.findUniqueOrThrow({
          where: { id: applicationId },
        });
        return mapApplicationEntity(updated);
      }

      const existing = await tx.managerApplication.findUnique({
        where: { id: applicationId },
        select: { status: true },
      });

      if (!existing) {
        throw new ResourceNotFoundException("Manager application was not found.");
      }

      throw new InvalidApplicationStateException();
    });
  }

  async #assertEligibility(
    client: PrismaService | Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const user = await client.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        erasureCompletedAt: true,
      },
    });

    if (!user) {
      throw new AccessTokenUnauthorizedException();
    }

    const [activeManagerMembership, pendingApplication, latestRejected] =
      await Promise.all([
        client.clubMembership.findFirst({
          where: {
            userId,
            role: PrismaClubMembershipRole.MANAGER,
            status: PrismaClubMembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
        client.managerApplication.findFirst({
          where: {
            userId,
            status: PrismaManagerApplicationStatus.PENDING,
          },
          select: { id: true },
        }),
        client.managerApplication.findFirst({
          where: {
            userId,
            status: PrismaManagerApplicationStatus.REJECTED,
          },
          orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
          select: { reviewedAt: true },
        }),
      ]);

    assertUserCanSubmitManagerApplication({
      accountStatus: mapAccountStatus(user.status),
      erasureCompletedAt: user.erasureCompletedAt,
      hasActiveManagerMembership: Boolean(activeManagerMembership),
      hasPendingApplication: Boolean(pendingApplication),
      latestRejectedReviewedAt: latestRejected?.reviewedAt ?? null,
    });
  }
}
