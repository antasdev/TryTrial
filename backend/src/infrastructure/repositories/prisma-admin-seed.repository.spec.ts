import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { PrismaService } from "../database/prisma/prisma.service";
import { PrismaAdminSeedRepository } from "./prisma-admin-seed.repository";

describe("PrismaAdminSeedRepository", () => {
  const createMockPrisma = () => {
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };

    const prisma = {
      user: {
        findUnique: jest.fn(),
      },
      userProfile: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    };

    return { prisma, tx };
  };

  it("creates verified ACTIVE ADMIN with UserProfile when email is free and avoids colliding usernames", async () => {
    const { prisma, tx } = createMockPrisma();
    prisma.userProfile.findMany.mockResolvedValueOnce([
      { userName: "admin" },
    ]);
    tx.user.create.mockResolvedValueOnce({
      id: "admin-uuid-1",
      email: "admin@trytrial.app",
      role: PrismaUserRole.ADMIN,
      status: PrismaAccountStatus.ACTIVE,
      profile: { userName: "admin01" },
    });

    const repo = new PrismaAdminSeedRepository(
      prisma as unknown as PrismaService,
    );
    const verifiedAt = new Date("2026-12-29T00:00:00.000Z");
    const result = await repo.createSeedAdmin({
      email: "admin@trytrial.app",
      passwordHash: "$argon2id$hashed",
      userNameCandidates: ["admin", "admin01", "admin02"],
      displayName: "Platform Administrator",
      emailVerifiedAt: verifiedAt,
    });

    expect(tx.user.create).toHaveBeenCalledWith({
      data: {
        email: "admin@trytrial.app",
        passwordHash: "$argon2id$hashed",
        role: PrismaUserRole.ADMIN,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
        profile: {
          create: {
            userName: "admin01",
            displayName: "Platform Administrator",
          },
        },
      },
      select: expect.any(Object) as Record<string, unknown>,
    });
    expect(result).toEqual({
      outcome: "CREATED",
      userId: "admin-uuid-1",
      email: "admin@trytrial.app",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      userName: "admin01",
    });
  });

  it("returns ALREADY_EXISTS inside transaction if email already exists without creating duplicate", async () => {
    const { prisma, tx } = createMockPrisma();
    tx.user.findUnique.mockResolvedValueOnce({
      id: "user-uuid-1",
      email: "admin@trytrial.app",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.ACTIVE,
      profile: { userName: "existing_user" },
    });

    const repo = new PrismaAdminSeedRepository(
      prisma as unknown as PrismaService,
    );
    const result = await repo.createSeedAdmin({
      email: "admin@trytrial.app",
      passwordHash: "$argon2id$hashed",
      userNameCandidates: ["admin", "admin01"],
      displayName: "Platform Administrator",
      emailVerifiedAt: new Date(),
    });

    expect(tx.user.create).not.toHaveBeenCalled();
    expect(result).toEqual({
      outcome: "ALREADY_EXISTS",
      userId: "user-uuid-1",
      email: "admin@trytrial.app",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      userName: "existing_user",
    });
  });
});
