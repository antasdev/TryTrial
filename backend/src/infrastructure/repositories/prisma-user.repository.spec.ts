import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  EmailAlreadyRegisteredException,
  UsernameTakenException,
} from "../../domain/exceptions/domain.exception";
import { PrismaService } from "../database/prisma/prisma.service";
import { PrismaUserRepository } from "./prisma-user.repository";

describe("PrismaUserRepository", () => {
  const makeKnownRequestError = (
    meta: Record<string, unknown>,
    code = "P2002",
  ): Error => {
    return new Prisma.PrismaClientKnownRequestError("Database request failed", {
      code,
      clientVersion: "7.10.1",
      meta,
    });
  };

  const makeNeonP2002Error = (fields: string[], table: string): Error =>
    makeKnownRequestError({
      modelName: "User",
      driverAdapterError: {
        name: "DriverAdapterError",
        cause: {
          originalCode: "23505",
          kind: "UniqueConstraintViolation",
          constraint: { fields },
          table,
        },
      },
    });

  it("creates pending User and UserProfile inside a Prisma transaction", async () => {
    const txUserCreate = jest.fn().mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.PENDING_VERIFICATION,
      profile: {
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      },
    });

    const prismaMock = {
      $transaction: jest.fn(
        async (
          cb: (tx: {
            user: { create: typeof txUserCreate };
          }) => Promise<unknown>,
        ) => cb({ user: { create: txUserCreate } }),
      ),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    const created = await repo.createPendingUserWithProfile({
      email: "rahul@example.com",
      passwordHash: "$argon2id$hashed",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });

    expect(txUserCreate).toHaveBeenCalledWith({
      data: {
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        profile: {
          create: {
            userName: "rahul_kerala",
            displayName: "Rahul Menon",
          },
        },
      },
      include: { profile: true },
    });
    expect(created).toEqual({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
  });

  it("maps P2002 email unique violation from meta.target to EmailAlreadyRegisteredException", async () => {
    const prismaMock = {
      $transaction: jest
        .fn()
        .mockRejectedValue(makeKnownRequestError({ target: ["email"] })),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toThrow(EmailAlreadyRegisteredException);
  });

  it("maps P2002 user_name unique violation from meta.target to UsernameTakenException", async () => {
    const prismaMock = {
      $transaction: jest
        .fn()
        .mockRejectedValue(makeKnownRequestError({ target: ["user_name"] })),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toThrow(UsernameTakenException);
  });

  it("maps Prisma 7 Neon P2002 email constraint to EmailAlreadyRegisteredException", async () => {
    const prismaMock = {
      $transaction: jest
        .fn()
        .mockRejectedValue(makeNeonP2002Error(["email"], "users")),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toThrow(EmailAlreadyRegisteredException);
  });

  it("maps Prisma 7 Neon P2002 user_name constraint to UsernameTakenException", async () => {
    const prismaMock = {
      $transaction: jest
        .fn()
        .mockRejectedValue(makeNeonP2002Error(["user_name"], "user_profile")),
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toThrow(UsernameTakenException);
  });

  it("rethrows unrelated P2002 and non-P2002 Prisma errors unchanged", async () => {
    const unrelatedUnique = makeNeonP2002Error(["phone_no"], "user_profile");
    const prismaConnectionError = makeKnownRequestError(
      { driverAdapterError: { cause: { kind: "ConnectionClosed" } } },
      "P1017",
    );

    const repoWithUnrelatedUnique = new PrismaUserRepository({
      $transaction: jest.fn().mockRejectedValue(unrelatedUnique),
    } as unknown as PrismaService);
    const repoWithConnectionError = new PrismaUserRepository({
      $transaction: jest.fn().mockRejectedValue(prismaConnectionError),
    } as unknown as PrismaService);

    await expect(
      repoWithUnrelatedUnique.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toBe(unrelatedUnique);

    await expect(
      repoWithConnectionError.createPendingUserWithProfile({
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      }),
    ).rejects.toBe(prismaConnectionError);
  });

  it("checks email existence through BasePrismaRepository delegate count", async () => {
    const count = jest
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockRejectedValueOnce(new Error("DB read error"));
    const prismaMock = {
      user: { count },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(repo.existsByEmail("rahul@example.com")).resolves.toBe(true);
    await expect(repo.existsByEmail("missing@example.com")).resolves.toBe(
      false,
    );
    await expect(repo.existsByEmail("err@example.com")).rejects.toThrow(
      "DB read error",
    );
    expect(count).toHaveBeenCalledWith({
      where: { email: "rahul@example.com" },
      take: 1,
    });
  });

  it("checks username existence on userProfile", async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({ id: "profile-1" })
      .mockResolvedValueOnce(null);
    const prismaMock = {
      userProfile: { findUnique },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(repo.existsByUserName("rahul_kerala")).resolves.toBe(true);
    await expect(repo.existsByUserName("available_user")).resolves.toBe(false);
    expect(findUnique).toHaveBeenCalledWith({
      where: { userName: "rahul_kerala" },
      select: { id: true },
    });
  });

  it("finds user verification summary by email without selecting passwordHash", async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        profile: {
          displayName: "Rahul Menon",
        },
      })
      .mockResolvedValueOnce(null);

    const repo = new PrismaUserRepository({
      user: { findUnique },
    } as unknown as PrismaService);

    await expect(
      repo.findForVerificationByEmail("rahul@example.com"),
    ).resolves.toEqual({
      userId: "user-1",
      email: "rahul@example.com",
      displayName: "Rahul Menon",
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });
    await expect(
      repo.findForVerificationByEmail("missing@example.com"),
    ).resolves.toBeNull();
    expect(findUnique).toHaveBeenCalledWith({
      where: { email: "rahul@example.com" },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        profile: {
          select: {
            displayName: true,
          },
        },
      },
    });
  });

  it("activates only PENDING_VERIFICATION users atomically and classifies non-pending states", async () => {
    const verifiedAt = new Date("2026-12-14T12:20:00.000Z");

    const buildTxPrisma = (
      updateCount: number,
      userRow: {
        id: string;
        email: string;
        status: PrismaAccountStatus;
        emailVerifiedAt: Date | null;
      } | null,
    ): PrismaService => {
      const updateMany = jest.fn().mockResolvedValue({ count: updateCount });
      const findUnique = jest.fn().mockResolvedValue(userRow);
      return {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              user: {
                updateMany: typeof updateMany;
                findUnique: typeof findUnique;
              };
            }) => Promise<unknown>,
          ) => cb({ user: { updateMany, findUnique } }),
        ),
      } as unknown as PrismaService;
    };

    const activatedRepo = new PrismaUserRepository(
      buildTxPrisma(1, {
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      }),
    );
    await expect(
      activatedRepo.activatePendingUser("user-1", verifiedAt),
    ).resolves.toEqual({
      status: "ACTIVATED",
      user: {
        userId: "user-1",
        email: "rahul@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      },
    });

    const alreadyActiveRepo = new PrismaUserRepository(
      buildTxPrisma(0, {
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
      }),
    );
    await expect(
      alreadyActiveRepo.activatePendingUser("user-1", verifiedAt),
    ).resolves.toMatchObject({ status: "ALREADY_ACTIVE" });

    const blockedRepo = new PrismaUserRepository(
      buildTxPrisma(0, {
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.BLOCKED,
        emailVerifiedAt: null,
      }),
    );
    await expect(
      blockedRepo.activatePendingUser("user-1", verifiedAt),
    ).resolves.toMatchObject({ status: "BLOCKED" });

    const inactiveRepo = new PrismaUserRepository(
      buildTxPrisma(0, {
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.INACTIVE,
        emailVerifiedAt: null,
      }),
    );
    await expect(
      inactiveRepo.activatePendingUser("user-1", verifiedAt),
    ).resolves.toMatchObject({ status: "INACTIVE" });

    const missingRepo = new PrismaUserRepository(buildTxPrisma(0, null));
    await expect(
      missingRepo.activatePendingUser("missing", verifiedAt),
    ).resolves.toEqual({ status: "NOT_FOUND" });
  });

  it("finds user verification summary by userId without selecting passwordHash", async () => {
    const verifiedAt = new Date("2026-12-14T12:30:00.000Z");
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-1",
        email: "rahul@example.com",
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: verifiedAt,
        profile: {
          displayName: "Rahul Menon",
        },
      })
      .mockResolvedValueOnce(null);

    const repo = new PrismaUserRepository({
      user: { findUnique },
    } as unknown as PrismaService);

    await expect(repo.findForVerificationById("user-1")).resolves.toEqual({
      userId: "user-1",
      email: "rahul@example.com",
      displayName: "Rahul Menon",
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: verifiedAt,
    });
    await expect(repo.findForVerificationById("missing")).resolves.toBeNull();
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        profile: {
          select: {
            displayName: true,
          },
        },
      },
    });
  });

  it("returns LoginUserRecord from findForLoginByEmail when user and profile exist", async () => {
    const emailVerifiedAt = new Date("2026-12-14T11:00:00.000Z");
    const userFindUnique = jest.fn().mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      passwordHash: "$argon2id$hashed",
      role: PrismaUserRole.USER,
      status: PrismaAccountStatus.ACTIVE,
      emailVerifiedAt,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      profile: {
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      },
    });

    const prismaMock = {
      user: { findUnique: userFindUnique },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    const result = await repo.findForLoginByEmail("rahul@example.com");

    expect(userFindUnique).toHaveBeenCalledWith({
      where: { email: "rahul@example.com" },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
        erasureRequestedAt: true,
        erasureScheduledAt: true,
        erasureCompletedAt: true,
        profile: {
          select: {
            userName: true,
            displayName: true,
          },
        },
      },
    });
    expect(result).toEqual({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      email: "rahul@example.com",
      passwordHash: "$argon2id$hashed",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
  });

  it("returns null from findForLoginByEmail when user or profile does not exist", async () => {
    const userFindUnique = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        passwordHash: "$argon2id$hashed",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-14T11:00:00.000Z"),
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCompletedAt: null,
        profile: null,
      });

    const prismaMock = {
      user: { findUnique: userFindUnique },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.findForLoginByEmail("missing@example.com"),
    ).resolves.toBeNull();
    await expect(
      repo.findForLoginByEmail("orphan@example.com"),
    ).resolves.toBeNull();
  });

  it("propagates database errors from findForLoginByEmail", async () => {
    const dbError = new Error("Database connection lost");
    const prismaMock = {
      user: {
        findUnique: jest.fn().mockRejectedValue(dbError),
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(repo.findForLoginByEmail("rahul@example.com")).rejects.toThrow(
      "Database connection lost",
    );
  });

  it("maps UserEntity via UserPrismaMapper in findById() and checks existence in existsById()", async () => {
    const createdAt = new Date("2026-12-10T08:00:00.000Z");
    const updatedAt = new Date("2026-12-14T09:00:00.000Z");
    const userFindUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-uuid-10",
        email: "rahul@example.com",
        passwordHash: "$argon2id$private-hash",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt: createdAt,
        blockedAt: null,
        blockedBy: null,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
        createdAt,
        updatedAt,
        profile: {
          id: "profile-uuid-10",
          userId: "user-uuid-10",
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kochi",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt,
          updatedAt,
        },
      })
      .mockResolvedValueOnce(null);
    const userCount = jest
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const prismaMock = {
      user: {
        findUnique: userFindUnique,
        count: userCount,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);
    const found = await repo.findById("user-uuid-10");

    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: "user-uuid-10" },
      include: { profile: true },
    });
    expect(found).toMatchObject({
      id: "user-uuid-10",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      profile: {
        id: "profile-uuid-10",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        location: "Kochi",
      },
    });
    expect(found && "passwordHash" in found).toBe(false);
    expect(found && "blockedBy" in found).toBe(false);

    await expect(repo.findById("missing-id")).resolves.toBeNull();
    await expect(repo.existsById("user-uuid-10")).resolves.toBe(true);
    await expect(repo.existsById("missing-id")).resolves.toBe(false);
  });

  it("maps SessionUserRecord via findForSessionById and returns null when missing", async () => {
    const emailVerifiedAt = new Date("2026-12-10T08:05:00.000Z");
    const userFindUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-uuid-11",
        email: "session@example.com",
        role: PrismaUserRole.ADMIN,
        status: PrismaAccountStatus.ACTIVE,
        emailVerifiedAt,
      })
      .mockResolvedValueOnce(null);

    const prismaMock = {
      user: {
        findUnique: userFindUnique,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(repo.findForSessionById("user-uuid-11")).resolves.toEqual({
      userId: "user-uuid-11",
      email: "session@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
    });
    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: "user-uuid-11" },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
      },
    });
    await expect(repo.findForSessionById("missing-id")).resolves.toBeNull();
  });

  it("loads user projections for password reset by email and id", async () => {
    const emailVerifiedAt = new Date("2026-01-01T00:00:00.000Z");
    const userFindUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: "user-uuid-20",
        email: "reset@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt,
        profile: { displayName: "Reset Player" },
      })
      .mockResolvedValueOnce({
        id: "user-uuid-20",
        email: "reset@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt,
        profile: { displayName: "Reset Player" },
      })
      .mockResolvedValueOnce(null);

    const prismaMock = {
      user: {
        findUnique: userFindUnique,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.findForPasswordResetByEmail("reset@example.com"),
    ).resolves.toEqual({
      userId: "user-uuid-20",
      email: "reset@example.com",
      displayName: "Reset Player",
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
    });
    await expect(
      repo.findForPasswordResetById("user-uuid-20"),
    ).resolves.toEqual({
      userId: "user-uuid-20",
      email: "reset@example.com",
      displayName: "Reset Player",
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
    });
    await expect(
      repo.findForPasswordResetById("missing-id"),
    ).resolves.toBeNull();
  });

  it("updates password hash only when user is ACTIVE", async () => {
    const userUpdateMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    const prismaMock = {
      user: {
        updateMany: userUpdateMany,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    await expect(
      repo.updatePasswordHash("user-uuid-21", "$argon2id$newhash"),
    ).resolves.toBe(true);
    expect(userUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "user-uuid-21",
        status: AccountStatus.ACTIVE,
      },
      data: {
        passwordHash: "$argon2id$newhash",
      },
    });
    await expect(
      repo.updatePasswordHash("user-uuid-suspended", "$argon2id$newhash"),
    ).resolves.toBe(false);
  });
});
