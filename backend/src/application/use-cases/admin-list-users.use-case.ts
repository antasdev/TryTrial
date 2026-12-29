import type {
  AdminListedUserRecord,
  AdminSortOrder,
  AdminUserSortField,
  IAdminUserRepository,
} from "../../domain/repositories/admin-user.repository.interface";
import type {
  AdminListUsersCommand,
  AdminListUsersResult,
  AdminUserSummaryItem,
} from "../dto/admin-users.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const DEFAULT_SORT_BY: AdminUserSortField = "createdAt";
const DEFAULT_SORT_ORDER: AdminSortOrder = "desc";

/**
 * Retrieves a paginated, filtered, and non-sensitive summary list of
 * registered users for platform administrators.
 */
export class AdminListUsersUseCase {
  constructor(
    private readonly adminUserRepository: IAdminUserRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: AdminListUsersCommand,
  ): Promise<AdminListUsersResult> {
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
    const normalizedSearch =
      typeof command.q === "string" && command.q.trim().length > 0
        ? command.q.trim()
        : undefined;
    const sortBy = command.sortBy ?? DEFAULT_SORT_BY;
    const sortOrder = command.sortOrder ?? DEFAULT_SORT_ORDER;

    let pageResult: { items: AdminListedUserRecord[]; totalItems: number };
    try {
      pageResult = await this.adminUserRepository.listUsers({
        page,
        limit,
        ...(command.role ? { role: command.role } : {}),
        ...(command.status ? { status: command.status } : {}),
        ...(normalizedSearch ? { search: normalizedSearch } : {}),
        sortBy,
        sortOrder,
      });
    } catch (error) {
      this.logger.error("Failed to list registered users for administrator", {
        page,
        limit,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    const totalPages =
      pageResult.totalItems === 0 ? 0 : Math.ceil(pageResult.totalItems / limit);

    return {
      items: pageResult.items.map((item) => this.toSummaryItem(item)),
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

  private toSummaryItem(record: AdminListedUserRecord): AdminUserSummaryItem {
    return {
      id: record.id,
      email: record.email,
      role: record.role,
      status: record.status,
      emailVerifiedAt: record.emailVerifiedAt
        ? record.emailVerifiedAt.toISOString()
        : null,
      blockedAt: record.blockedAt ? record.blockedAt.toISOString() : null,
      blockedBy: record.blockedBy,
      createdAt: record.createdAt.toISOString(),
      profile: record.profile
        ? {
            userName: record.profile.userName,
            displayName: record.profile.displayName,
          }
        : null,
    };
  }
}
