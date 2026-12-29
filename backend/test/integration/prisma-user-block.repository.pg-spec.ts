import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import {
  BlockRelationshipNotFoundException,
  CannotBlockSelfException,
  UserAlreadyBlockedException,
  UserNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaUserBlockRepository } from "../../src/infrastructure/repositories/prisma-user-block.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaUserBlockRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaUserBlockRepository;
  const createdUserIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_blk_${prefix}_${suffix}`.toLowerCase();
  };

  async function createTestUser(
    prefix: string,
    overrides?: {
      status?: PrismaAccountStatus;
      profileImage?: string | null;
      erasureCompletedAt?: Date | null;
    },
  ): Promise<{
    userId: string;
    userName: string;
    displayName: string;
  }> {
    const token = uniqueToken(prefix);
    const email = `${token}@example.com`;
    const userName = token.slice(0, 50);
    const displayName = `Player ${prefix}`;

    const user = await prismaService.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email,
          passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$blkhash",
          role: PrismaUserRole.USER,
          status: overrides?.status ?? PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
          erasureCompletedAt: overrides?.erasureCompletedAt ?? null,
        },
        select: { id: true },
      });

      await tx.userProfile.create({
        data: {
          userId: createdUser.id,
          userName,
          displayName,
          phoneNo: "+919876543210",
          bio: "Private bio",
          location: "Kochi",
          profileImage: overrides?.profileImage ?? null,
        },
      });

      return createdUser;
    });

    createdUserIds.add(user.id);
    return { userId: user.id, userName, displayName };
  }

  beforeAll(async () => {
    const { databaseTestUrl } = resolveSafePgTestEnv();
    const testConfig = {
      get: (key: string): string | undefined => {
        if (key === "NODE_ENV") return "test";
        if (key === "DATABASE_URL") return databaseTestUrl;
        return undefined;
      },
    } as unknown as ConfigService;

    prismaService = new PrismaService(testConfig);
    prismaService.onModuleInit();
    await prismaService.$queryRaw`SELECT 1`;
    repository = new PrismaUserBlockRepository(prismaService);
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    if (userIds.length === 0) {
      return;
    }

    try {
      await prismaService.$transaction(async (tx) => {
        await tx.userBlock.deleteMany({
          where: {
            OR: [
              { blockerUserId: { in: userIds } },
              { blockedUserId: { in: userIds } },
            ],
          },
        });
        await tx.userProfile.deleteMany({
          where: { userId: { in: userIds } },
        });
        await tx.user.deleteMany({
          where: { id: { in: userIds } },
        });
      });
    } finally {
      createdUserIds.clear();
    }
  });

  afterAll(async () => {
    if (prismaService) {
      await prismaService.onModuleDestroy();
    }
  });

  it("creates directional block without modifying User.status or creating reverse block", async () => {
    const userA = await createTestUser("dir-a");
    const userB = await createTestUser("dir-b");

    const created = await repository.createBlock({
      blockerUserId: userA.userId,
      blockedUserId: userB.userId,
    });

    expect(created.blockerUserId).toBe(userA.userId);
    expect(created.blockedUserId).toBe(userB.userId);
    expect(created.blockedAt).toBeInstanceOf(Date);

    const reverseBlock = await prismaService.userBlock.findUnique({
      where: {
        blockerUserId_blockedUserId: {
          blockerUserId: userB.userId,
          blockedUserId: userA.userId,
        },
      },
    });
    expect(reverseBlock).toBeNull();

    const targetUser = await prismaService.user.findUnique({
      where: { id: userB.userId },
      select: { status: true, blockedAt: true, blockedBy: true },
    });
    expect(targetUser).toEqual({
      status: PrismaAccountStatus.ACTIVE,
      blockedAt: null,
      blockedBy: null,
    });
  });

  it("enforces unique blocker/blocked pair including concurrent createBlock calls", async () => {
    const userA = await createTestUser("dup-a");
    const userB = await createTestUser("dup-b");

    const results = await Promise.allSettled([
      repository.createBlock({
        blockerUserId: userA.userId,
        blockedUserId: userB.userId,
      }),
      repository.createBlock({
        blockerUserId: userA.userId,
        blockedUserId: userB.userId,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(UserAlreadyBlockedException);
  });

  it("rejects self-blocking via domain/repository and database CHECK constraint", async () => {
    const userA = await createTestUser("self-a");

    await expect(
      repository.createBlock({
        blockerUserId: userA.userId,
        blockedUserId: userA.userId,
      }),
    ).rejects.toBeInstanceOf(CannotBlockSelfException);

    await expect(
      prismaService.userBlock.create({
        data: {
          blockerUserId: userA.userId,
          blockedUserId: userA.userId,
        },
      }),
    ).rejects.toThrow(/user_blocks_no_self_block_chk/);
  });

  it("rejects nonexistent, inactive, suspended, pending-verification, and erased targets with UserNotFoundException", async () => {
    const userA = await createTestUser("elig-a");
    const inactive = await createTestUser("elig-inact", {
      status: PrismaAccountStatus.INACTIVE,
    });
    const suspended = await createTestUser("elig-blk", {
      status: PrismaAccountStatus.BLOCKED,
    });
    const pending = await createTestUser("elig-pend", {
      status: PrismaAccountStatus.PENDING_VERIFICATION,
    });
    const erased = await createTestUser("elig-erased", {
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: new Date(),
    });

    for (const targetId of [
      randomUUID(),
      inactive.userId,
      suspended.userId,
      pending.userId,
      erased.userId,
    ]) {
      await expect(
        repository.createBlock({
          blockerUserId: userA.userId,
          blockedUserId: targetId,
        }),
      ).rejects.toBeInstanceOf(UserNotFoundException);
    }
  });

  it("supports independent mutual blocks and removes only A->B when A unblocks B", async () => {
    const userA = await createTestUser("mut-a");
    const userB = await createTestUser("mut-b");

    await repository.createBlock({
      blockerUserId: userA.userId,
      blockedUserId: userB.userId,
    });
    await repository.createBlock({
      blockerUserId: userB.userId,
      blockedUserId: userA.userId,
    });

    await expect(
      repository.deleteBlock({
        blockerUserId: userA.userId,
        blockedUserId: userB.userId,
      }),
    ).resolves.toEqual({
      unblockedUserId: userB.userId,
      unblocked: true,
    });

    const abAfter = await prismaService.userBlock.findUnique({
      where: {
        blockerUserId_blockedUserId: {
          blockerUserId: userA.userId,
          blockedUserId: userB.userId,
        },
      },
    });
    const baAfter = await prismaService.userBlock.findUnique({
      where: {
        blockerUserId_blockedUserId: {
          blockerUserId: userB.userId,
          blockedUserId: userA.userId,
        },
      },
    });

    expect(abAfter).toBeNull();
    expect(baAfter).not.toBeNull();

    await expect(
      repository.deleteBlock({
        blockerUserId: userA.userId,
        blockedUserId: userB.userId,
      }),
    ).rejects.toBeInstanceOf(BlockRelationshipNotFoundException);
  });

  it("lists only the blocker's blocked users with pagination and minimal identifying fields", async () => {
    const userA = await createTestUser("list-a");
    const userB = await createTestUser("list-b", {
      profileImage: "public/users/list-b/avatar.webp",
    });
    const userC = await createTestUser("list-c");
    const userD = await createTestUser("list-d");

    await repository.createBlock({
      blockerUserId: userA.userId,
      blockedUserId: userB.userId,
    });
    await repository.createBlock({
      blockerUserId: userA.userId,
      blockedUserId: userC.userId,
    });
    await repository.createBlock({
      blockerUserId: userD.userId,
      blockedUserId: userA.userId,
    });

    const page1 = await repository.listBlockedUsers({
      blockerUserId: userA.userId,
      page: 1,
      limit: 1,
    });
    const page2 = await repository.listBlockedUsers({
      blockerUserId: userA.userId,
      page: 2,
      limit: 1,
    });

    expect(page1.totalItems).toBe(2);
    expect(page1.items).toHaveLength(1);
    expect(page2.items).toHaveLength(1);

    const allItems = [...page1.items, ...page2.items];
    expect(allItems.map((item) => item.blockedUserId).sort()).toEqual(
      [userB.userId, userC.userId].sort(),
    );

    const bItem = allItems.find((item) => item.blockedUserId === userB.userId);
    expect(bItem).toEqual({
      blockId: expect.any(String) as string,
      blockedUserId: userB.userId,
      userName: userB.userName,
      displayName: userB.displayName,
      profileImage: "public/users/list-b/avatar.webp",
      blockedAt: expect.any(Date) as Date,
    });
  });

  it("cascades UserBlock deletion when a referenced bare User is deleted", async () => {
    const bareTokenA = uniqueToken("cas-a");
    const bareTokenB = uniqueToken("cas-b");

    const bareA = await prismaService.user.create({
      data: {
        email: `${bareTokenA}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });
    const bareB = await prismaService.user.create({
      data: {
        email: `${bareTokenB}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });
    createdUserIds.add(bareA.id);
    createdUserIds.add(bareB.id);

    await repository.createBlock({
      blockerUserId: bareA.id,
      blockedUserId: bareB.id,
    });

    await prismaService.user.delete({ where: { id: bareA.id } });
    createdUserIds.delete(bareA.id);

    const remaining = await prismaService.userBlock.count({
      where: { blockerUserId: bareA.id },
    });
    expect(remaining).toBe(0);
  });

  it("orders paginated blocked users deterministically by blockedAt DESC then id DESC when timestamps are equal", async () => {
    const userA = await createTestUser("tie-a");
    const userB = await createTestUser("tie-b");
    const userC = await createTestUser("tie-c");
    const userD = await createTestUser("tie-d");

    const identicalTimestamp = new Date("2026-12-29T12:00:00.000Z");
    const blockIds = [
      "11111111-1111-4111-8111-111111111111",
      "33333333-3333-4333-8333-333333333333",
      "22222222-2222-4222-8222-222222222222",
    ];

    await prismaService.userBlock.createMany({
      data: [
        {
          id: blockIds[0],
          blockerUserId: userA.userId,
          blockedUserId: userB.userId,
          blockedAt: identicalTimestamp,
        },
        {
          id: blockIds[1],
          blockerUserId: userA.userId,
          blockedUserId: userC.userId,
          blockedAt: identicalTimestamp,
        },
        {
          id: blockIds[2],
          blockerUserId: userA.userId,
          blockedUserId: userD.userId,
          blockedAt: identicalTimestamp,
        },
      ],
    });

    const page1 = await repository.listBlockedUsers({
      blockerUserId: userA.userId,
      page: 1,
      limit: 2,
    });
    const page2 = await repository.listBlockedUsers({
      blockerUserId: userA.userId,
      page: 2,
      limit: 2,
    });

    expect(page1.totalItems).toBe(3);
    expect(page1.items.map((item) => item.blockId)).toEqual([
      "33333333-3333-4333-8333-333333333333",
      "22222222-2222-4222-8222-222222222222",
    ]);
    expect(page2.items.map((item) => item.blockId)).toEqual([
      "11111111-1111-4111-8111-111111111111",
    ]);
  });

  it("maps real PostgreSQL P2003 foreign-key failure from concurrent target deletion to UserNotFoundException", async () => {
    const bareTokenA = uniqueToken("race-a");
    const bareTokenB = uniqueToken("race-b");

    const bareA = await prismaService.user.create({
      data: {
        email: `${bareTokenA}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });
    const bareB = await prismaService.user.create({
      data: {
        email: `${bareTokenB}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });
    createdUserIds.add(bareA.id);
    createdUserIds.add(bareB.id);

    const originalTransaction =
      prismaService.$transaction.bind(prismaService);
    const raceProxy = {
      $transaction: async (
        fn: (tx: unknown) => Promise<unknown>,
      ): Promise<unknown> =>
        originalTransaction(async (realTx) => {
          const wrappedTx = {
            user: {
              findUnique: async (args: Parameters<typeof realTx.user.findUnique>[0]) => {
                const found = await realTx.user.findUnique(args);
                // Simulate concurrent deletion of target user after eligibility check
                // and before userBlock.create runs in PostgreSQL.
                await prismaService.user.delete({ where: { id: bareB.id } });
                createdUserIds.delete(bareB.id);
                return found;
              },
            },
            userBlock: realTx.userBlock,
          };
          return fn(wrappedTx);
        }),
    } as unknown as PrismaService;

    const raceRepo = new PrismaUserBlockRepository(raceProxy);
    await expect(
      raceRepo.createBlock({
        blockerUserId: bareA.id,
        blockedUserId: bareB.id,
      }),
    ).rejects.toBeInstanceOf(UserNotFoundException);
  });

  it("checks directional block existence via isBlockedBy", async () => {
    const userA = await createTestUser("chk-a");
    const userB = await createTestUser("chk-b");

    await repository.createBlock({
      blockerUserId: userA.userId,
      blockedUserId: userB.userId,
    });

    await expect(
      repository.isBlockedBy({
        blockerUserId: userA.userId,
        blockedUserId: userB.userId,
      }),
    ).resolves.toBe(true);
    await expect(
      repository.isBlockedBy({
        blockerUserId: userB.userId,
        blockedUserId: userA.userId,
      }),
    ).resolves.toBe(false);
  });
});
