import {
  AccessTokenUnauthorizedException,
  DomainException,
} from "../../domain/exceptions/domain.exception";
import type {
  BlockedUserSummaryRecord,
  IUserBlockRepository,
} from "../../domain/repositories/user-block.repository.interface";
import type {
  BlockedUserListItem,
  ListBlockedUsersCommand,
  ListBlockedUsersResult,
} from "../dto/user-block.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

/**
 * Retrieves the authenticated user's paginated list of blocked accounts with
 * minimal identifying fields only.
 */
export class ListBlockedUsersUseCase {
  constructor(
    private readonly userBlockRepository: IUserBlockRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: ListBlockedUsersCommand,
  ): Promise<ListBlockedUsersResult> {
    const blockerUserId =
      typeof command.blockerUserId === "string"
        ? command.blockerUserId.trim()
        : "";
    if (!blockerUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    const page =
      typeof command.page === "number" &&
      Number.isInteger(command.page) &&
      command.page >= 1
        ? command.page
        : DEFAULT_PAGE;
    const limit =
      typeof command.limit === "number" &&
      Number.isInteger(command.limit) &&
      command.limit >= 1
        ? Math.min(command.limit, MAX_LIMIT)
        : DEFAULT_LIMIT;

    let pageResult: { items: BlockedUserSummaryRecord[]; totalItems: number };
    try {
      pageResult = await this.userBlockRepository.listBlockedUsers({
        blockerUserId,
        page,
        limit,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to list blocked users in PostgreSQL", {
          blockerUserId,
          page,
          limit,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }

    const totalPages =
      pageResult.totalItems === 0 ? 0 : Math.ceil(pageResult.totalItems / limit);

    return {
      items: pageResult.items.map((item) => this.toListItem(item)),
      pagination: {
        page,
        limit,
        totalItems: pageResult.totalItems,
        totalPages,
        hasNextPage: totalPages > 0 && page < totalPages,
        hasPreviousPage: page > 1 && totalPages > 0,
      },
    };
  }

  private toListItem(record: BlockedUserSummaryRecord): BlockedUserListItem {
    return {
      blockId: record.blockId,
      blockedUserId: record.blockedUserId,
      userName: record.userName,
      displayName: record.displayName,
      profileImage: record.profileImage,
      blockedAt: record.blockedAt.toISOString(),
    };
  }
}
