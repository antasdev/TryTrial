import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  ForbiddenActionException,
  InvalidAccountStateException,
  ResourceNotFoundException,
} from "../../domain/exceptions/domain.exception";
import { PrismaService } from "../database/prisma/prisma.service";
import { PrismaAdminUserRepository } from "./prisma-admin-user.repository";

describe("PrismaAdminUserRepository", () => {
  const createMockPrisma = () => {
    const tx = {
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    };

    return { prisma, tx };
  };

  it("uses explicit safe select projection, filters, search, and allowlisted sorting in listUsers", async () => {
    const { prisma, tx } = createMockPrisma();
    const createdAt = new Date("2026-12-20T10:00:00.000Z");
    tx.user.findMany.mockResolvedValueOnce([
      {
        id: "user-1",
        email: "player@example.com",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: createdAt,
        blockedAt: null,
        blockedBy: null,
        createdAt,
        profile: {
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
        },
      },
    ]);
    tx.user.count.mockResolvedValueOnce(1);

    const repo = new PrismaAdminUserRepository(
      prisma as unknown as PrismaService,
    );
    const result = await repo.listUsers({
      page: 2,
      limit: 10,
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      search: "rahul",
      sortBy: "role",
      sortOrder: "asc",
    });

    const findManyCalls = tx.user.findMany.mock.calls as Array<
      [
        {
          select: Record<string, unknown>;
          orderBy: unknown;
          skip: number;
          take: number;
          where: Record<string, unknown>;
        },
      ]
    >;
    const findManyArg = findManyCalls[0]?.[0];

    expect(findManyArg.select).toEqual({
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
    });
    expect("passwordHash" in findManyArg.select).toBe(false);
    expect(findManyArg.orderBy).toEqual([
      { role: "asc" },
      { createdAt: "desc" },
      { id: "asc" },
    ]);
    expect(findManyArg.skip).toBe(10);
    expect(findManyArg.take).toBe(10);
    expect(result.totalItems).toBe(1);
    expect(result.items[0]).toMatchObject({
      id: "user-1",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      profile: { userName: "rahul_kerala", displayName: "Rahul Menon" },
    });
  });

  it("suspends eligible USER and rejects missing, self, ADMIN, or already BLOCKED accounts", async () => {
    const { prisma, tx } = createMockPrisma();
    const repo = new PrismaAdminUserRepository(
      prisma as unknown as PrismaService,
    );
    const adminId = "admin-1";
    const blockedAt = new Date("2026-12-29T12:00:00.000Z");

    tx.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      repo.suspendUser({ targetUserId: "missing", adminUserId: adminId, blockedAt }),
    ).rejects.toBeInstanceOf(ResourceNotFoundException);

    tx.user.findUnique.mockResolvedValueOnce({
      id: adminId,
      role: PrismaUserRole.ADMIN,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    await expect(
      repo.suspendUser({ targetUserId: adminId, adminUserId: adminId, blockedAt }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);

    tx.user.findUnique.mockResolvedValueOnce({
      id: "other-admin",
      role: PrismaUserRole.ADMIN,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    await expect(
      repo.suspendUser({
        targetUserId: "other-admin",
        adminUserId: adminId,
        blockedAt,
      }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);

    tx.user.findUnique.mockResolvedValueOnce({
      id: "user-blocked",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.BLOCKED,
      erasureCompletedAt: null,
    });
    await expect(
      repo.suspendUser({
        targetUserId: "user-blocked",
        adminUserId: adminId,
        blockedAt,
      }),
    ).rejects.toBeInstanceOf(InvalidAccountStateException);

    tx.user.findUnique.mockResolvedValueOnce({
      id: "user-ok",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    tx.user.update.mockResolvedValueOnce({
      id: "user-ok",
      status: PrismaAccountStatus.BLOCKED,
      blockedAt,
      blockedBy: adminId,
    });

    await expect(
      repo.suspendUser({ targetUserId: "user-ok", adminUserId: adminId, blockedAt }),
    ).resolves.toEqual({
      userId: "user-ok",
      status: AccountStatus.BLOCKED,
      blockedAt,
      blockedBy: adminId,
    });
  });

  it("reactivates eligible BLOCKED/INACTIVE USER and rejects unverified, erased, pending-erasure, ADMIN, and missing users", async () => {
    const { prisma, tx } = createMockPrisma();
    const repo = new PrismaAdminUserRepository(
      prisma as unknown as PrismaService,
    );

    tx.user.findUnique.mockResolvedValueOnce(null);
    await expect(
      repo.reactivateUser({ targetUserId: "missing" }),
    ).rejects.toBeInstanceOf(ResourceNotFoundException);

    tx.user.findUnique.mockResolvedValueOnce({
      id: "admin-target",
      role: PrismaUserRole.ADMIN,
      status: PrismaAccountStatus.INACTIVE,
      emailVerifiedAt: new Date(),
      erasureRequestedAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });
    await expect(
      repo.reactivateUser({ targetUserId: "admin-target" }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);

    for (const ineligible of [
      {
        id: "u1",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        erasureRequestedAt: null,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      },
      {
        id: "u2",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.INACTIVE,
        emailVerifiedAt: new Date(),
        erasureRequestedAt: new Date(),
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      },
      {
        id: "u3",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.INACTIVE,
        emailVerifiedAt: new Date(),
        erasureRequestedAt: new Date(),
        erasureCancelledAt: null,
        erasureCompletedAt: new Date(),
      },
      {
        id: "u4",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        erasureRequestedAt: null,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      },
    ]) {
      tx.user.findUnique.mockResolvedValueOnce(ineligible);
      await expect(
        repo.reactivateUser({ targetUserId: ineligible.id }),
      ).rejects.toBeInstanceOf(InvalidAccountStateException);
    }

    tx.user.findUnique.mockResolvedValueOnce({
      id: "u-blocked",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.BLOCKED,
      emailVerifiedAt: new Date(),
      erasureRequestedAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
    });
    tx.user.update.mockResolvedValueOnce({
      id: "u-blocked",
      status: PrismaAccountStatus.ACTIVE,
    });

    await expect(
      repo.reactivateUser({ targetUserId: "u-blocked" }),
    ).resolves.toEqual({
      userId: "u-blocked",
      status: AccountStatus.ACTIVE,
    });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: "u-blocked" },
      data: {
        status: PrismaAccountStatus.ACTIVE,
        blockedAt: null,
        blockedBy: null,
      },
      select: { id: true, status: true },
    });
  });
});
