import { Injectable } from "@nestjs/common";
import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
  User as PrismaUserRecord,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { ResourceNotFoundException } from "../../domain/exceptions/domain.exception";
import {
  assertAdminCanReactivateUser,
  assertAdminCanSuspendUser,
} from "../../domain/policies/account-lifecycle.policy";
import {
  ADMIN_USER_REPOSITORY,
  type AdminListedUserRecord,
  type AdminListUsersFilter,
  type AdminListUsersPageResult,
  type AdminReactivateUserInput,
  type AdminReactivateUserResult,
  type AdminSortOrder,
  type AdminSuspendUserInput,
  type AdminSuspendUserResult,
  type AdminUserSortField,
  type IAdminUserRepository,
} from "../../domain/repositories/admin-user.repository.interface";
import { PrismaService } from "../database/prisma/prisma.service";
import { UserPrismaMapper } from "../mappers/user-prisma.mapper";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

export { ADMIN_USER_REPOSITORY };

const ADMIN_USER_LIST_SELECT = {
  id: true,
  email: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  blockedAt: true,
  blockedBy: true,
  createdAt: true,
  profile: {
    select: {
      userName: true,
      displayName: true,
    },
  },
} as const;

@Injectable()
export class PrismaAdminUserRepository
  extends BasePrismaRepository<
    PrismaUserRecord,
    Prisma.UserWhereUniqueInput,
    Prisma.UserWhereInput,
    Prisma.UserCreateInput,
    Prisma.UserUpdateInput
  >
  implements IAdminUserRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaUserRecord,
    Prisma.UserWhereUniqueInput,
    Prisma.UserWhereInput,
    Prisma.UserCreateInput,
    Prisma.UserUpdateInput
  > {
    return (tx ?? this.prisma).user;
  }

  async listUsers(
    filter: AdminListUsersFilter,
  ): Promise<AdminListUsersPageResult> {
    const where = this.buildListWhere(filter);
    const orderBy = this.buildOrderBy(filter.sortBy, filter.sortOrder);
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.user.findMany({
          where,
          select: ADMIN_USER_LIST_SELECT,
          orderBy,
          skip,
          take: filter.limit,
        }),
        tx.user.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    return {
      items: rows.map((row) => this.toListedUserRecord(row)),
      totalItems,
    };
  }

  async suspendUser(
    input: AdminSuspendUserInput,
  ): Promise<AdminSuspendUserResult> {
    return this.runInTransaction(async (tx) => {
      const snapshot = await this.lockAdminTargetSnapshot(
        tx,
        input.targetUserId,
      );

      assertAdminCanSuspendUser(
        {
          userId: snapshot.id,
          role: UserPrismaMapper.toRole(snapshot.role),
          status: UserPrismaMapper.toAccountStatus(snapshot.status),
          erasureCompletedAt: snapshot.erasureCompletedAt,
        },
        input.adminUserId,
      );

      const updated = await tx.user.update({
        where: { id: input.targetUserId },
        data: {
          status: PrismaAccountStatus.BLOCKED,
          blockedAt: input.blockedAt,
          blockedBy: input.adminUserId,
        },
        select: {
          id: true,
          status: true,
          blockedAt: true,
          blockedBy: true,
        },
      });

      return {
        userId: updated.id,
        status: AccountStatus.BLOCKED,
        blockedAt: updated.blockedAt ?? input.blockedAt,
        blockedBy: updated.blockedBy ?? input.adminUserId,
      };
    });
  }

  async reactivateUser(
    input: AdminReactivateUserInput,
  ): Promise<AdminReactivateUserResult> {
    return this.runInTransaction(async (tx) => {
      const snapshot = await this.lockAdminTargetSnapshot(
        tx,
        input.targetUserId,
      );

      assertAdminCanReactivateUser({
        role: UserPrismaMapper.toRole(snapshot.role),
        status: UserPrismaMapper.toAccountStatus(snapshot.status),
        emailVerifiedAt: snapshot.emailVerifiedAt,
        erasureRequestedAt: snapshot.erasureRequestedAt,
        erasureCancelledAt: snapshot.erasureCancelledAt,
        erasureCompletedAt: snapshot.erasureCompletedAt,
      });

      const updated = await tx.user.update({
        where: { id: input.targetUserId },
        data: {
          status: PrismaAccountStatus.ACTIVE,
          blockedAt: null,
          blockedBy: null,
        },
        select: {
          id: true,
          status: true,
        },
      });

      return {
        userId: updated.id,
        status: AccountStatus.ACTIVE,
      };
    });
  }

  private async lockAdminTargetSnapshot(
    tx: Prisma.TransactionClient,
    targetUserId: string,
  ): Promise<{
    id: string;
    role: PrismaUserRole;
    status: PrismaAccountStatus;
    emailVerifiedAt: Date | null;
    erasureRequestedAt: Date | null;
    erasureCancelledAt: Date | null;
    erasureCompletedAt: Date | null;
  }> {
    let snapshot: {
      id: string;
      role: PrismaUserRole;
      status: PrismaAccountStatus;
      emailVerifiedAt: Date | null;
      erasureRequestedAt: Date | null;
      erasureCancelledAt: Date | null;
      erasureCompletedAt: Date | null;
    } | null = null;

    if (typeof tx.$queryRaw === "function") {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          role: PrismaUserRole;
          status: PrismaAccountStatus;
          email_verified_at: Date | null;
          erasure_requested_at: Date | null;
          erasure_cancelled_at: Date | null;
          erasure_completed_at: Date | null;
        }>
      >`SELECT id, role, status, email_verified_at, erasure_requested_at, erasure_cancelled_at, erasure_completed_at FROM users WHERE id = ${targetUserId}::uuid FOR UPDATE`;

      if (rows.length > 0) {
        const row = rows[0];
        snapshot = {
          id: row.id,
          role: row.role,
          status: row.status,
          emailVerifiedAt: row.email_verified_at,
          erasureRequestedAt: row.erasure_requested_at,
          erasureCancelledAt: row.erasure_cancelled_at,
          erasureCompletedAt: row.erasure_completed_at,
        };
      }
    } else {
      snapshot = await tx.user.findUnique({
        where: { id: targetUserId },
        select: {
          id: true,
          role: true,
          status: true,
          emailVerifiedAt: true,
          erasureRequestedAt: true,
          erasureCancelledAt: true,
          erasureCompletedAt: true,
        },
      });
    }

    if (!snapshot) {
      throw new ResourceNotFoundException("User account was not found.");
    }

    return snapshot;
  }

  private buildListWhere(filter: AdminListUsersFilter): Prisma.UserWhereInput {
    return {
      ...(filter.role ? { role: this.toPrismaRole(filter.role) } : {}),
      ...(filter.status ? { status: this.toPrismaStatus(filter.status) } : {}),
      ...(filter.search
        ? {
            OR: [
              {
                email: {
                  contains: filter.search,
                  mode: "insensitive",
                },
              },
              {
                profile: {
                  is: {
                    userName: {
                      contains: filter.search,
                      mode: "insensitive",
                    },
                  },
                },
              },
              {
                profile: {
                  is: {
                    displayName: {
                      contains: filter.search,
                      mode: "insensitive",
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(
    sortBy: AdminUserSortField,
    sortOrder: AdminSortOrder,
  ): Prisma.UserOrderByWithRelationInput[] {
    switch (sortBy) {
      case "status":
        return [{ status: sortOrder }, { createdAt: "desc" }, { id: "asc" }];
      case "role":
        return [{ role: sortOrder }, { createdAt: "desc" }, { id: "asc" }];
      case "createdAt":
      default:
        return [{ createdAt: sortOrder }, { id: "asc" }];
    }
  }

  private toPrismaRole(role: UserRole): PrismaUserRole {
    return role === UserRole.ADMIN ? PrismaUserRole.ADMIN : PrismaUserRole.USER;
  }

  private toPrismaStatus(status: AccountStatus): PrismaAccountStatus {
    switch (status) {
      case AccountStatus.ACTIVE:
        return PrismaAccountStatus.ACTIVE;
      case AccountStatus.INACTIVE:
        return PrismaAccountStatus.INACTIVE;
      case AccountStatus.BLOCKED:
        return PrismaAccountStatus.BLOCKED;
      case AccountStatus.PENDING_VERIFICATION:
        return PrismaAccountStatus.PENDING_VERIFICATION;
    }
  }

  private toListedUserRecord(row: {
    id: string;
    email: string;
    role: PrismaUserRole;
    status: PrismaAccountStatus;
    emailVerifiedAt: Date | null;
    blockedAt: Date | null;
    blockedBy: string | null;
    createdAt: Date;
    profile: { userName: string; displayName: string } | null;
  }): AdminListedUserRecord {
    return {
      id: row.id,
      email: row.email,
      role: UserPrismaMapper.toRole(row.role),
      status: UserPrismaMapper.toAccountStatus(row.status),
      emailVerifiedAt: row.emailVerifiedAt,
      blockedAt: row.blockedAt,
      blockedBy: row.blockedBy,
      createdAt: row.createdAt,
      profile: row.profile
        ? {
            userName: row.profile.userName,
            displayName: row.profile.displayName,
          }
        : null,
    };
  }
}
