import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import type { IAdminUserRepository } from "../../domain/repositories/admin-user.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { AdminListUsersUseCase } from "./admin-list-users.use-case";

describe("AdminListUsersUseCase", () => {
  let adminUserRepository: jest.Mocked<Pick<IAdminUserRepository, "listUsers">>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: AdminListUsersUseCase;

  beforeEach(() => {
    adminUserRepository = {
      listUsers: jest.fn().mockResolvedValue({
        items: [],
        totalItems: 0,
      }),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new AdminListUsersUseCase(
      adminUserRepository as unknown as IAdminUserRepository,
      logger,
    );
  });

  it("applies default pagination/sorting and calculates pagination metadata cleanly", async () => {
    const createdAt = new Date("2026-12-20T10:00:00.000Z");
    const emailVerifiedAt = new Date("2026-12-20T10:05:00.000Z");
    adminUserRepository.listUsers.mockResolvedValueOnce({
      items: [
        {
          id: "user-1",
          email: "player@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt,
          blockedAt: null,
          blockedBy: null,
          createdAt,
          profile: {
            userName: "rahul_kerala",
            displayName: "Rahul Menon",
          },
        },
      ],
      totalItems: 45,
    });

    const result = await useCase.execute({});

    expect(adminUserRepository.listUsers).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
    });
    expect(result).toEqual({
      items: [
        {
          id: "user-1",
          email: "player@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          emailVerifiedAt: emailVerifiedAt.toISOString(),
          blockedAt: null,
          blockedBy: null,
          createdAt: createdAt.toISOString(),
          profile: {
            userName: "rahul_kerala",
            displayName: "Rahul Menon",
          },
        },
      ],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 45,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });
  });

  it("passes role, status, trimmed search, sortBy, sortOrder, and caps limit at 50", async () => {
    adminUserRepository.listUsers.mockResolvedValueOnce({
      items: [],
      totalItems: 0,
    });

    const result = await useCase.execute({
      page: 2,
      limit: 80,
      role: UserRole.USER,
      status: AccountStatus.BLOCKED,
      q: "  rahul  ",
      sortBy: "status",
      sortOrder: "asc",
    });

    expect(adminUserRepository.listUsers).toHaveBeenCalledWith({
      page: 2,
      limit: 50,
      role: UserRole.USER,
      status: AccountStatus.BLOCKED,
      search: "rahul",
      sortBy: "status",
      sortOrder: "asc",
    });
    expect(result.pagination).toEqual({
      page: 2,
      limit: 50,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("logs sanitized metadata and rethrows when repository fails", async () => {
    const dbError = new Error("DB error");
    adminUserRepository.listUsers.mockRejectedValueOnce(dbError);

    await expect(useCase.execute({ page: 1, limit: 10 })).rejects.toBe(dbError);
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to list registered users for administrator",
      {
        page: 1,
        limit: 10,
        errorName: "Error",
      },
    );
  });
});
