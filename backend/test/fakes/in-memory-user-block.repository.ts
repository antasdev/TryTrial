import { randomUUID } from "node:crypto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import {
  BlockRelationshipNotFoundException,
  UserAlreadyBlockedException,
  UserNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import { assertValidBlockPair } from "../../src/domain/policies/user-block.policy";
import type {
  BlockedUsersPairInput,
  BlockedUserSummaryRecord,
  CreateUserBlockInput,
  DeleteUserBlockInput,
  DeleteUserBlockResult,
  IUserBlockRepository,
  ListBlockedUsersFilter,
  ListBlockedUsersPageResult,
  UserBlockRecord,
} from "../../src/domain/repositories/user-block.repository.interface";
import type { InMemoryUserRepository } from "./in-memory-user.repository";

export class InMemoryUserBlockRepository
  implements jest.Mocked<IUserBlockRepository>
{
  private readonly blocks = new Map<string, UserBlockRecord>();

  constructor(private readonly userRepository: InMemoryUserRepository) {}

  private keyFor(blockerUserId: string, blockedUserId: string): string {
    return `${blockerUserId}::${blockedUserId}`;
  }

  getAllBlocks(): UserBlockRecord[] {
    return Array.from(this.blocks.values());
  }

  reset(): void {
    this.blocks.clear();
  }

  createBlock: jest.MockedFunction<IUserBlockRepository["createBlock"]> =
    jest.fn((input: CreateUserBlockInput): Promise<UserBlockRecord> => {
      try {
        assertValidBlockPair(input.blockerUserId, input.blockedUserId);
      } catch (error) {
        return Promise.reject(
          error instanceof Error ? error : new Error("Invalid block pair."),
        );
      }

      const target = this.userRepository.getById(input.blockedUserId);
      if (
        !target ||
        target.status !== AccountStatus.ACTIVE ||
        target.erasureCompletedAt !== null
      ) {
        return Promise.reject(new UserNotFoundException());
      }

      const key = this.keyFor(input.blockerUserId, input.blockedUserId);
      if (this.blocks.has(key)) {
        return Promise.reject(new UserAlreadyBlockedException());
      }

      const record: UserBlockRecord = {
        id: randomUUID(),
        blockerUserId: input.blockerUserId,
        blockedUserId: input.blockedUserId,
        blockedAt: new Date(),
      };
      this.blocks.set(key, record);
      return Promise.resolve(record);
    });

  deleteBlock: jest.MockedFunction<IUserBlockRepository["deleteBlock"]> =
    jest.fn((input: DeleteUserBlockInput): Promise<DeleteUserBlockResult> => {
      const key = this.keyFor(input.blockerUserId, input.blockedUserId);
      const removed = this.blocks.delete(key);
      if (!removed) {
        return Promise.reject(new BlockRelationshipNotFoundException());
      }

      return Promise.resolve({
        unblockedUserId: input.blockedUserId,
        unblocked: true,
      });
    });

  listBlockedUsers: jest.MockedFunction<
    IUserBlockRepository["listBlockedUsers"]
  > = jest.fn(
    (filter: ListBlockedUsersFilter): Promise<ListBlockedUsersPageResult> => {
      const owned = Array.from(this.blocks.values())
        .filter((row) => row.blockerUserId === filter.blockerUserId)
        .sort((a, b) => {
          const timeDiff = b.blockedAt.getTime() - a.blockedAt.getTime();
          if (timeDiff !== 0) {
            return timeDiff;
          }
          return b.id.localeCompare(a.id);
        });

      const skip = (filter.page - 1) * filter.limit;
      const sliced = owned.slice(skip, skip + filter.limit);

      const items: BlockedUserSummaryRecord[] = sliced.map((row) => {
        const target = this.userRepository.getById(row.blockedUserId);
        return {
          blockId: row.id,
          blockedUserId: row.blockedUserId,
          userName: target?.profile?.userName ?? null,
          displayName: target?.profile?.displayName ?? null,
          profileImage: target?.profile?.profileImage ?? null,
          blockedAt: row.blockedAt,
        };
      });

      return Promise.resolve({
        items,
        totalItems: owned.length,
      });
    },
  );

  isBlockedBy: jest.MockedFunction<IUserBlockRepository["isBlockedBy"]> =
    jest.fn((input: BlockedUsersPairInput): Promise<boolean> => {
      return Promise.resolve(
        this.blocks.has(
          this.keyFor(input.blockerUserId, input.blockedUserId),
        ),
      );
    });
}
