import { Injectable } from "@nestjs/common";
import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
  UserBlock as PrismaUserBlockRecord,
} from "../../../generated/prisma/client";
import {
  BlockRelationshipNotFoundException,
  CannotBlockSelfException,
  UserAlreadyBlockedException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import { assertValidBlockPair } from "../../domain/policies/user-block.policy";
import {
  type BlockedUsersPairInput,
  type BlockedUserSummaryRecord,
  type CreateUserBlockInput,
  type DeleteUserBlockInput,
  type DeleteUserBlockResult,
  type IUserBlockRepository,
  type ListBlockedUsersFilter,
  type ListBlockedUsersPageResult,
  USER_BLOCK_REPOSITORY,
  type UserBlockRecord,
} from "../../domain/repositories/user-block.repository.interface";
import {
  extractForeignKeyConstraintTokens,
  isPrismaForeignKeyConstraintError,
} from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

export { USER_BLOCK_REPOSITORY };

const BLOCKED_USER_LIST_SELECT = {
  id: true,
  blockedUserId: true,
  blockedAt: true,
  blocked: {
    select: {
      profile: {
        select: {
          userName: true,
          displayName: true,
          profileImage: true,
        },
      },
    },
  },
} as const;

function isSelfBlockCheckViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("user_blocks_no_self_block_chk");
}

function isTargetUserForeignKeyViolation(
  error: Prisma.PrismaClientKnownRequestError,
): boolean {
  const tokens = extractForeignKeyConstraintTokens(error);
  return tokens.some(
    (token) =>
      token === "user_blocks_blocked_user_id_fkey" ||
      token === "blocked_user_id" ||
      token.includes("blocked_user_id"),
  );
}

@Injectable()
export class PrismaUserBlockRepository
  extends BasePrismaRepository<
    PrismaUserBlockRecord,
    Prisma.UserBlockWhereUniqueInput,
    Prisma.UserBlockWhereInput,
    Prisma.UserBlockCreateInput,
    Prisma.UserBlockUpdateInput
  >
  implements IUserBlockRepository
{
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  protected getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    PrismaUserBlockRecord,
    Prisma.UserBlockWhereUniqueInput,
    Prisma.UserBlockWhereInput,
    Prisma.UserBlockCreateInput,
    Prisma.UserBlockUpdateInput
  > {
    return (tx ?? this.prisma).userBlock;
  }

  async createBlock(input: CreateUserBlockInput): Promise<UserBlockRecord> {
    assertValidBlockPair(input.blockerUserId, input.blockedUserId);

    try {
      return await this.runInTransaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: input.blockedUserId },
          select: {
            id: true,
            status: true,
            erasureCompletedAt: true,
          },
        });

        if (
          !target ||
          target.status !== PrismaAccountStatus.ACTIVE ||
          target.erasureCompletedAt !== null
        ) {
          throw new UserNotFoundException();
        }

        const created = await tx.userBlock.create({
          data: {
            blockerUserId: input.blockerUserId,
            blockedUserId: input.blockedUserId,
          },
          select: {
            id: true,
            blockerUserId: true,
            blockedUserId: true,
            blockedAt: true,
          },
        });

        return {
          id: created.id,
          blockerUserId: created.blockerUserId,
          blockedUserId: created.blockedUserId,
          blockedAt: created.blockedAt,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new UserAlreadyBlockedException();
      }
      if (
        isPrismaForeignKeyConstraintError(error) &&
        isTargetUserForeignKeyViolation(error)
      ) {
        throw new UserNotFoundException();
      }
      if (isSelfBlockCheckViolation(error)) {
        throw new CannotBlockSelfException();
      }
      throw error;
    }
  }

  async deleteBlock(
    input: DeleteUserBlockInput,
  ): Promise<DeleteUserBlockResult> {
    const result = await this.prisma.userBlock.deleteMany({
      where: {
        blockerUserId: input.blockerUserId,
        blockedUserId: input.blockedUserId,
      },
    });

    if (result.count === 0) {
      throw new BlockRelationshipNotFoundException();
    }

    return {
      unblockedUserId: input.blockedUserId,
      unblocked: true,
    };
  }

  async listBlockedUsers(
    filter: ListBlockedUsersFilter,
  ): Promise<ListBlockedUsersPageResult> {
    const where: Prisma.UserBlockWhereInput = {
      blockerUserId: filter.blockerUserId,
    };
    const skip = (filter.page - 1) * filter.limit;

    const { rows, totalItems } = await this.runInTransaction(async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.userBlock.findMany({
          where,
          select: BLOCKED_USER_LIST_SELECT,
          orderBy: [{ blockedAt: "desc" }, { id: "desc" }],
          skip,
          take: filter.limit,
        }),
        tx.userBlock.count({ where }),
      ]);

      return { rows: foundRows, totalItems: count };
    });

    const items: BlockedUserSummaryRecord[] = rows.map((row) => ({
      blockId: row.id,
      blockedUserId: row.blockedUserId,
      userName: row.blocked.profile?.userName ?? null,
      displayName: row.blocked.profile?.displayName ?? null,
      profileImage: row.blocked.profile?.profileImage ?? null,
      blockedAt: row.blockedAt,
    }));

    return {
      items,
      totalItems,
    };
  }

  async isBlockedBy(input: BlockedUsersPairInput): Promise<boolean> {
    return this.existsRecord({
      blockerUserId: input.blockerUserId,
      blockedUserId: input.blockedUserId,
    });
  }
}
