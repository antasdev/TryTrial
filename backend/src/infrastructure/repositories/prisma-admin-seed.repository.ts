import { Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
  User as PrismaUserRecord,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { UsernameTakenException } from "../../domain/exceptions/domain.exception";
import {
  ADMIN_SEED_REPOSITORY,
  type AdminSeedExistingUserRecord,
  type CreateSeedAdminInput,
  type CreateSeedAdminResult,
  type IAdminSeedRepository,
} from "../../domain/repositories/admin-seed.repository.interface";
import { PrismaService } from "../database/prisma/prisma.service";
import { UserPrismaMapper } from "../mappers/user-prisma.mapper";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

export { ADMIN_SEED_REPOSITORY };

@Injectable()
export class PrismaAdminSeedRepository
  extends BasePrismaRepository<
    PrismaUserRecord,
    Prisma.UserWhereUniqueInput,
    Prisma.UserWhereInput,
    Prisma.UserCreateInput,
    Prisma.UserUpdateInput
  >
  implements IAdminSeedRepository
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

  async findForSeedByEmail(
    email: string,
  ): Promise<AdminSeedExistingUserRecord | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        profile: {
          select: {
            userName: true,
          },
        },
      },
    });

    if (!user) {
      return null;
    }

    return {
      userId: user.id,
      email: user.email,
      role: UserPrismaMapper.toRole(user.role),
      status: UserPrismaMapper.toAccountStatus(user.status),
      userName: user.profile?.userName ?? null,
    };
  }

  async createSeedAdmin(
    input: CreateSeedAdminInput,
  ): Promise<CreateSeedAdminResult> {
    const existingProfiles = await this.prisma.userProfile.findMany({
      where: {
        userName: {
          in: input.userNameCandidates,
        },
      },
      select: {
        userName: true,
      },
    });

    const takenUserNames = new Set(
      existingProfiles.map((profile) => profile.userName),
    );
    const basePrefix = (input.userNameCandidates[0] ?? "admin").slice(0, 40);
    const candidates = [
      ...input.userNameCandidates.filter(
        (candidate) => !takenUserNames.has(candidate),
      ),
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
      `${basePrefix}_${randomBytes(3).toString("hex")}`,
    ];

    for (const userName of candidates) {
      try {
        return await this.runInTransaction(async (tx) => {
          const existing = await tx.user.findUnique({
            where: { email: input.email },
            select: {
              id: true,
              email: true,
              role: true,
              status: true,
              profile: {
                select: {
                  userName: true,
                },
              },
            },
          });

          if (existing) {
            return {
              outcome: "ALREADY_EXISTS" as const,
              userId: existing.id,
              email: existing.email,
              role: UserPrismaMapper.toRole(existing.role),
              status: UserPrismaMapper.toAccountStatus(existing.status),
              userName: existing.profile?.userName ?? null,
            };
          }

          const created = await tx.user.create({
            data: {
              email: input.email,
              passwordHash: input.passwordHash,
              role: PrismaUserRole.ADMIN,
              status: PrismaAccountStatus.ACTIVE,
              emailVerifiedAt: input.emailVerifiedAt,
              profile: {
                create: {
                  userName,
                  displayName: input.displayName,
                },
              },
            },
            select: {
              id: true,
              email: true,
              role: true,
              status: true,
              profile: {
                select: {
                  userName: true,
                },
              },
            },
          });

          return {
            outcome: "CREATED" as const,
            userId: created.id,
            email: created.email,
            role: UserPrismaMapper.toRole(created.role),
            status: UserPrismaMapper.toAccountStatus(created.status),
            userName: created.profile?.userName ?? userName,
          };
        });
      } catch (error) {
        if (!this.isUniqueConstraintError(error)) {
          throw error;
        }

        const fields = this.getUniqueConstraintFields(error);
        if (fields.some((field) => this.isUserNameConflict(field))) {
          continue;
        }

        if (fields.some((field) => this.isEmailConflict(field))) {
          const raced = await this.findForSeedByEmail(input.email);
          if (raced) {
            return {
              outcome: "ALREADY_EXISTS",
              userId: raced.userId,
              email: raced.email,
              role: raced.role,
              status: raced.status,
              userName: raced.userName,
            };
          }
        }

        throw error;
      }
    }

    throw new UsernameTakenException();
  }

  private isEmailConflict(field: string): boolean {
    const normalized = field.toLowerCase();
    return normalized === "email" || normalized.includes("email");
  }

  private isUserNameConflict(field: string): boolean {
    const normalized = field.toLowerCase();
    return normalized === "user_name" || normalized.includes("user_name");
  }
}
