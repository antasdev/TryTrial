import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
} from "../../../generated/prisma/client";
import {
  BlockRelationshipNotFoundException,
  CannotBlockSelfException,
  UserAlreadyBlockedException,
  UserNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { PrismaService } from "../database/prisma/prisma.service";
import { PrismaUserBlockRepository } from "./prisma-user-block.repository";

describe("PrismaUserBlockRepository", () => {
  const blockerUserId = "550e8400-e29b-41d4-a716-446655440000";
  const blockedUserId = "550e8400-e29b-41d4-a716-446655440001";

  let txMock: {
    user: { findUnique: jest.Mock };
    userBlock: {
      create: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
  };
  let prismaMock: {
    $transaction: jest.Mock;
    userBlock: {
      deleteMany: jest.Mock;
      count: jest.Mock;
    };
  };
  let repository: PrismaUserBlockRepository;

  beforeEach(() => {
    txMock = {
      user: {
        findUnique: jest.fn(),
      },
      userBlock: {
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
    };
    prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
      userBlock: {
        deleteMany: jest.fn(),
        count: jest.fn(),
      },
    };
    repository = new PrismaUserBlockRepository(
      prismaMock as unknown as PrismaService,
    );
  });

  it("rejects self-blocking before touching Prisma", async () => {
    await expect(
      repository.createBlock({
        blockerUserId,
        blockedUserId: blockerUserId,
      }),
    ).rejects.toBeInstanceOf(CannotBlockSelfException);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("creates a block for an ACTIVE non-erased target user", async () => {
    const blockedAt = new Date("2026-12-29T11:00:00.000Z");
    txMock.user.findUnique.mockResolvedValue({
      id: blockedUserId,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    txMock.userBlock.create.mockResolvedValue({
      id: "block-1",
      blockerUserId,
      blockedUserId,
      blockedAt,
    });

    const result = await repository.createBlock({
      blockerUserId,
      blockedUserId,
    });

    expect(result).toEqual({
      id: "block-1",
      blockerUserId,
      blockedUserId,
      blockedAt,
    });
  });

  it("throws UserNotFoundException when target is missing, inactive, blocked, pending, or erased", async () => {
    for (const target of [
      null,
      {
        id: blockedUserId,
        status: PrismaAccountStatus.INACTIVE,
        erasureCompletedAt: null,
      },
      {
        id: blockedUserId,
        status: PrismaAccountStatus.BLOCKED,
        erasureCompletedAt: null,
      },
      {
        id: blockedUserId,
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        erasureCompletedAt: null,
      },
      {
        id: blockedUserId,
        status: PrismaAccountStatus.ACTIVE,
        erasureCompletedAt: new Date(),
      },
    ]) {
      txMock.user.findUnique.mockResolvedValueOnce(target);

      await expect(
        repository.createBlock({ blockerUserId, blockedUserId }),
      ).rejects.toBeInstanceOf(UserNotFoundException);
    }
  });

  it("maps Prisma P2002 unique violation to UserAlreadyBlockedException", async () => {
    txMock.user.findUnique.mockResolvedValue({
      id: blockedUserId,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    txMock.userBlock.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint", {
        code: "P2002",
        clientVersion: "7.10.1",
      }),
    );

    await expect(
      repository.createBlock({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(UserAlreadyBlockedException);
  });

  it("maps concurrent target-user P2003 FK error to UserNotFoundException while preserving unrelated FK errors", async () => {
    txMock.user.findUnique.mockResolvedValue({
      id: blockedUserId,
      status: PrismaAccountStatus.ACTIVE,
      erasureCompletedAt: null,
    });
    txMock.userBlock.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint", {
        code: "P2003",
        clientVersion: "7.10.1",
        meta: {
          driverAdapterError: {
            cause: {
              kind: "ForeignKeyConstraintViolation",
              constraint: {
                index: "user_blocks_blocked_user_id_fkey",
              },
            },
          },
        },
      }),
    );

    await expect(
      repository.createBlock({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(UserNotFoundException);

    txMock.userBlock.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint", {
        code: "P2003",
        clientVersion: "7.10.1",
        meta: {
          field_name: "user_blocks_blocker_user_id_fkey",
        },
      }),
    );

    await expect(
      repository.createBlock({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it("deletes scoped directional block and throws BlockRelationshipNotFoundException when count is 0", async () => {
    prismaMock.userBlock.deleteMany.mockResolvedValueOnce({ count: 1 });
    await expect(
      repository.deleteBlock({ blockerUserId, blockedUserId }),
    ).resolves.toEqual({
      unblockedUserId: blockedUserId,
      unblocked: true,
    });

    prismaMock.userBlock.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      repository.deleteBlock({ blockerUserId, blockedUserId }),
    ).rejects.toBeInstanceOf(BlockRelationshipNotFoundException);
  });

  it("lists paginated minimal blocked-user records scoped to blockerUserId", async () => {
    const blockedAt = new Date("2026-12-29T11:30:00.000Z");
    txMock.userBlock.findMany.mockResolvedValue([
      {
        id: "block-1",
        blockedUserId,
        blockedAt,
        blocked: {
          profile: {
            userName: "arjun_st",
            displayName: "Arjun ST",
            profileImage: "public/users/u1/avatar.webp",
          },
        },
      },
    ]);
    txMock.userBlock.count.mockResolvedValue(1);

    const page = await repository.listBlockedUsers({
      blockerUserId,
      page: 1,
      limit: 20,
    });

    expect(txMock.userBlock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { blockerUserId },
        orderBy: [{ blockedAt: "desc" }, { id: "desc" }],
        skip: 0,
        take: 20,
      }),
    );
    expect(page).toEqual({
      items: [
        {
          blockId: "block-1",
          blockedUserId,
          userName: "arjun_st",
          displayName: "Arjun ST",
          profileImage: "public/users/u1/avatar.webp",
          blockedAt,
        },
      ],
      totalItems: 1,
    });
  });

  it("checks directional block existence via isBlockedBy", async () => {
    prismaMock.userBlock.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    await expect(
      repository.isBlockedBy({ blockerUserId, blockedUserId }),
    ).resolves.toBe(true);
    await expect(
      repository.isBlockedBy({ blockerUserId, blockedUserId }),
    ).resolves.toBe(false);
  });
});
