import {
  AccountStatus as PrismaAccountStatus,
  Prisma,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountErasurePendingException,
  AccountInactiveException,
  AccountNotVerifiedException,
  AccountSuspendedException,
  EmailAlreadyRegisteredException,
  ErasureCancellationExpiredException,
  UsernameTakenException,
  VerificationTokenInvalidException,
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
        playerProfile: {
          select: {
            id: true,
          },
        },
        clubMemberships: {
          where: {
            status: "ACTIVE",
            club: { status: "ACTIVE" },
          },
          take: 1,
          select: {
            id: true,
            clubId: true,
            role: true,
            joinedAt: true,
            club: { select: { name: true } },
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
      include: {
        profile: true,
        playerProfile: { select: { id: true } },
        clubMemberships: {
          where: {
            status: "ACTIVE",
            club: { status: "ACTIVE" },
          },
          take: 1,
          select: {
            id: true,
            clubId: true,
            role: true,
            joinedAt: true,
            club: { select: { name: true } },
          },
        },
      },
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

  it("finds own UserProfile by userId with explicit select excluding user table secrets and preserves nullable fields and dateOfBirth", async () => {
    const createdAt = new Date("2026-12-10T08:00:00.000Z");
    const updatedAt = new Date("2026-12-14T09:30:00.000Z");
    const dateOfBirth = new Date("2001-05-14T00:00:00.000Z");
    const lastSeenAt = new Date("2026-12-14T09:20:00.000Z");

    const userProfileFindUnique = jest
      .fn<
        Promise<Record<string, unknown> | null>,
        [{ where: { userId: string }; select: Record<string, unknown> }]
      >()
      .mockResolvedValueOnce({
        id: "profile-uuid-1",
        userId: "user-uuid-22",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: "+919876543210",
        dateOfBirth,
        profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
        bio: "Midfielder",
        location: "Kochi, Kerala",
        showOnlineStatus: true,
        lastSeenAt,
        createdAt,
        updatedAt,
      })
      .mockResolvedValueOnce({
        id: "profile-uuid-2",
        userId: "user-uuid-23",
        userName: "minimal_user",
        displayName: "Minimal User",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: null,
        bio: null,
        location: null,
        showOnlineStatus: false,
        lastSeenAt: null,
        createdAt,
        updatedAt,
      })
      .mockResolvedValueOnce(null);

    const prismaMock = {
      userProfile: {
        findUnique: userProfileFindUnique,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    const populated = await repo.findOwnProfileByUserId("user-uuid-22");
    expect(userProfileFindUnique).toHaveBeenCalledWith({
      where: { userId: "user-uuid-22" },
      select: {
        id: true,
        userId: true,
        userName: true,
        displayName: true,
        phoneNo: true,
        dateOfBirth: true,
        profileImage: true,
        bio: true,
        location: true,
        showOnlineStatus: true,
        lastSeenAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const firstCallArg = userProfileFindUnique.mock.calls[0]?.[0];
    const selectArg = firstCallArg?.select;
    expect(selectArg).not.toHaveProperty("user");
    expect(selectArg).not.toHaveProperty("passwordHash");
    expect(selectArg).not.toHaveProperty("blockedBy");

    expect(populated).toEqual({
      id: "profile-uuid-1",
      userId: "user-uuid-22",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: "+919876543210",
      dateOfBirth,
      profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
      bio: "Midfielder",
      location: "Kochi, Kerala",
      showOnlineStatus: true,
      lastSeenAt,
      createdAt,
      updatedAt,
    });

    const nullableProfile = await repo.findOwnProfileByUserId("user-uuid-23");
    expect(nullableProfile).toEqual({
      id: "profile-uuid-2",
      userId: "user-uuid-23",
      userName: "minimal_user",
      displayName: "Minimal User",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
      createdAt,
      updatedAt,
    });

    await expect(
      repo.findOwnProfileByUserId("missing-user-id"),
    ).resolves.toBeNull();
  });

  it("finds active public user profile without private fields or PlayerProfile filters", async () => {
    const lastSeenAt = new Date("2026-12-20T12:00:00.000Z");
    const userProfileFindFirst = jest
      .fn<
        Promise<Record<string, unknown> | null>,
        [
          {
            where: Record<string, unknown>;
            select: Record<string, unknown>;
          },
        ]
      >()
      .mockResolvedValueOnce({
        id: "profile-uuid-1",
        userId: "user-uuid-99",
        userName: "arjun_kerala",
        displayName: "Arjun Nair",
        profileImage: "public/users/user-uuid-99/avatar.webp",
        bio: "Center back",
        location: "Kozhikode",
        showOnlineStatus: true,
        lastSeenAt,
      })
      .mockResolvedValueOnce(null);

    const repo = new PrismaUserRepository({
      userProfile: {
        findFirst: userProfileFindFirst,
      },
    } as unknown as PrismaService);

    const found = await repo.findPublicProfileByUserId("user-uuid-99");
    expect(found).toEqual({
      id: "profile-uuid-1",
      userId: "user-uuid-99",
      userName: "arjun_kerala",
      displayName: "Arjun Nair",
      profileImage: "public/users/user-uuid-99/avatar.webp",
      bio: "Center back",
      location: "Kozhikode",
      showOnlineStatus: true,
      lastSeenAt,
    });
    expect(userProfileFindFirst).toHaveBeenCalledWith({
      where: {
        userId: "user-uuid-99",
        user: {
          status: PrismaAccountStatus.ACTIVE,
          erasureCompletedAt: null,
        },
      },
      select: {
        id: true,
        userId: true,
        userName: true,
        displayName: true,
        profileImage: true,
        bio: true,
        location: true,
        showOnlineStatus: true,
        lastSeenAt: true,
      },
    });

    await expect(
      repo.findPublicProfileByUserId("inactive-or-missing-id"),
    ).resolves.toBeNull();
  });

  it("updates only supplied profile fields, preserves UTC date-only values, clears nulls, and translates P2025/P2002", async () => {
    const createdAt = new Date("2026-12-10T08:00:00.000Z");
    const updatedAt = new Date("2026-12-22T09:00:00.000Z");
    const dob = new Date("2001-05-14T00:00:00.000Z");

    const userProfileUpdate = jest
      .fn<
        Promise<Record<string, unknown>>,
        [
          {
            where: { userId: string };
            data: Record<string, unknown>;
            select: Record<string, unknown>;
          },
        ]
      >()
      .mockResolvedValueOnce({
        id: "profile-uuid-1",
        userId: "user-uuid-24",
        userName: "rahul_new",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: dob,
        profileImage: null,
        bio: "Forward",
        location: "Kochi",
        showOnlineStatus: false,
        lastSeenAt: null,
        createdAt,
        updatedAt,
      })
      .mockResolvedValueOnce({
        id: "profile-uuid-1",
        userId: "user-uuid-24",
        userName: "rahul_new",
        displayName: "Rahul Menon",
        phoneNo: null,
        dateOfBirth: null,
        profileImage: null,
        bio: null,
        location: null,
        showOnlineStatus: false,
        lastSeenAt: null,
        createdAt,
        updatedAt,
      })
      .mockRejectedValueOnce(makeKnownRequestError({ modelName: "UserProfile" }, "P2025"))
      .mockRejectedValueOnce(
        makeNeonP2002Error(["user_name"], "user_profile"),
      );

    const prismaMock = {
      userProfile: {
        update: userProfileUpdate,
      },
    } as unknown as PrismaService;

    const repo = new PrismaUserRepository(prismaMock);

    const partialResult = await repo.updateOwnProfileByUserId("user-uuid-24", {
      userName: "rahul_new",
      dateOfBirth: new Date("2001-05-14T18:30:00.000Z"),
      bio: "Forward",
    });

    const firstCall = userProfileUpdate.mock.calls[0]?.[0];
    expect(firstCall?.where).toEqual({ userId: "user-uuid-24" });
    expect(firstCall?.data).toEqual({
      userName: "rahul_new",
      dateOfBirth: dob,
      bio: "Forward",
    });
    expect("displayName" in (firstCall?.data ?? {})).toBe(false);
    expect("phoneNo" in (firstCall?.data ?? {})).toBe(false);
    expect(firstCall?.select).not.toHaveProperty("user");
    expect(firstCall?.select).not.toHaveProperty("passwordHash");
    expect(firstCall?.select).not.toHaveProperty("blockedBy");
    expect(partialResult?.dateOfBirth).toEqual(dob);

    await repo.updateOwnProfileByUserId("user-uuid-24", {
      phoneNo: null,
      dateOfBirth: null,
      bio: null,
      location: null,
    });
    expect(userProfileUpdate.mock.calls[1]?.[0].data).toEqual({
      phoneNo: null,
      dateOfBirth: null,
      bio: null,
      location: null,
    });

    await expect(
      repo.updateOwnProfileByUserId("missing-user-id", { bio: "Hello" }),
    ).resolves.toBeNull();

    await expect(
      repo.updateOwnProfileByUserId("user-uuid-24", { userName: "taken_name" }),
    ).rejects.toBeInstanceOf(UsernameTakenException);
  });

  describe("deactivateOwnAccount", () => {
    it("transitions verified ACTIVE user to INACTIVE inside a transaction while preserving audit timestamps", async () => {
      const txQueryRaw = jest.fn().mockResolvedValue([
        {
          status: PrismaAccountStatus.ACTIVE,
          email_verified_at: new Date("2026-12-10T08:00:00.000Z"),
          erasure_requested_at: null,
          erasure_scheduled_at: null,
          erasure_completed_at: null,
        },
      ]);
      const txUserUpdate = jest.fn().mockResolvedValue({
        id: "user-uuid-deact",
        status: PrismaAccountStatus.INACTIVE,
      });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);
      const outcome = await repo.deactivateOwnAccount("user-uuid-deact");

      expect(outcome).toEqual({
        userId: "user-uuid-deact",
        status: AccountStatus.INACTIVE,
      });
      expect(txQueryRaw).toHaveBeenCalledTimes(1);
      expect(txUserUpdate).toHaveBeenCalledWith({
        where: { id: "user-uuid-deact" },
        data: { status: PrismaAccountStatus.INACTIVE },
        select: { id: true, status: true },
      });
    });

    it("rejects blocked, inactive, pending-erasure, pending-verification, and missing users without updating", async () => {
      const verifiedAt = new Date("2026-12-10T08:00:00.000Z");
      const futureScheduled = new Date(Date.now() + 86_400_000);
      const requestedAt = new Date(Date.now() - 3_600_000);

      const snapshots: Array<Array<Record<string, unknown>>> = [
        [
          {
            status: PrismaAccountStatus.BLOCKED,
            email_verified_at: verifiedAt,
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: verifiedAt,
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: verifiedAt,
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: futureScheduled,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.PENDING_VERIFICATION,
            email_verified_at: null,
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [],
      ];

      const txUserUpdate = jest.fn();
      const txQueryRaw = jest.fn().mockImplementation(() => {
        return Promise.resolve(snapshots.shift() ?? []);
      });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);

      await expect(repo.deactivateOwnAccount("u1")).rejects.toBeInstanceOf(
        AccountSuspendedException,
      );
      await expect(repo.deactivateOwnAccount("u2")).rejects.toBeInstanceOf(
        AccountInactiveException,
      );
      await expect(repo.deactivateOwnAccount("u3")).rejects.toBeInstanceOf(
        AccountErasurePendingException,
      );
      await expect(repo.deactivateOwnAccount("u4")).rejects.toBeInstanceOf(
        AccountNotVerifiedException,
      );
      await expect(repo.deactivateOwnAccount("u5")).rejects.toBeInstanceOf(
        AccessTokenUnauthorizedException,
      );
      expect(txUserUpdate).not.toHaveBeenCalled();
    });
  });

  describe("requestAccountErasure", () => {
    it("transitions verified ACTIVE user to INACTIVE with 30-day erasure schedule inside a transaction", async () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const scheduledAt = new Date("2027-01-06T18:00:00.000Z");
      const txQueryRaw = jest.fn().mockResolvedValue([
        {
          status: PrismaAccountStatus.ACTIVE,
          email_verified_at: new Date("2026-12-01T08:00:00.000Z"),
          erasure_requested_at: null,
          erasure_scheduled_at: null,
          erasure_completed_at: null,
        },
      ]);
      const txUserUpdate = jest.fn().mockResolvedValue({
        id: "user-uuid-erase",
        status: PrismaAccountStatus.INACTIVE,
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
      });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);
      const outcome = await repo.requestAccountErasure({
        userId: "user-uuid-erase",
        requestedAt,
        scheduledAt,
      });

      expect(outcome).toEqual({
        userId: "user-uuid-erase",
        status: AccountStatus.INACTIVE,
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
      });
      expect(txUserUpdate).toHaveBeenCalledWith({
        where: { id: "user-uuid-erase" },
        data: {
          status: PrismaAccountStatus.INACTIVE,
          erasureRequestedAt: requestedAt,
          erasureScheduledAt: scheduledAt,
          erasureCancelledAt: null,
        },
        select: {
          id: true,
          status: true,
          erasureRequestedAt: true,
          erasureScheduledAt: true,
        },
      });
    });

    it("rejects blocked, inactive, duplicate pending-erasure, unverified, and missing users", async () => {
      const requestedAt = new Date("2026-12-20T00:00:00.000Z");
      const scheduledAt = new Date("2027-01-19T00:00:00.000Z");
      const snapshots: Array<Array<Record<string, unknown>>> = [
        [
          {
            status: PrismaAccountStatus.BLOCKED,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            erasure_requested_at: new Date("2026-12-19T00:00:00.000Z"),
            erasure_scheduled_at: new Date("2027-01-18T00:00:00.000Z"),
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.PENDING_VERIFICATION,
            email_verified_at: null,
            erasure_requested_at: null,
            erasure_scheduled_at: null,
            erasure_completed_at: null,
          },
        ],
        [],
      ];

      const txUserUpdate = jest.fn();
      const txQueryRaw = jest.fn().mockImplementation(() => {
        return Promise.resolve(snapshots.shift() ?? []);
      });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);

      await expect(
        repo.requestAccountErasure({ userId: "u1", requestedAt, scheduledAt }),
      ).rejects.toBeInstanceOf(AccountSuspendedException);
      await expect(
        repo.requestAccountErasure({ userId: "u2", requestedAt, scheduledAt }),
      ).rejects.toBeInstanceOf(AccountInactiveException);
      await expect(
        repo.requestAccountErasure({ userId: "u3", requestedAt, scheduledAt }),
      ).rejects.toBeInstanceOf(AccountErasurePendingException);
      await expect(
        repo.requestAccountErasure({ userId: "u4", requestedAt, scheduledAt }),
      ).rejects.toBeInstanceOf(AccountNotVerifiedException);
      await expect(
        repo.requestAccountErasure({ userId: "u5", requestedAt, scheduledAt }),
      ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
      expect(txUserUpdate).not.toHaveBeenCalled();
    });
  });

  describe("findErasureStatusByUserId", () => {
    it("selects only non-sensitive erasure timestamps from PostgreSQL and returns null when missing", async () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const scheduledAt = new Date("2027-01-06T18:00:00.000Z");
      const userFindUnique = jest
        .fn()
        .mockResolvedValueOnce({
          erasureRequestedAt: requestedAt,
          erasureScheduledAt: scheduledAt,
          erasureCancelledAt: null,
          erasureCompletedAt: null,
        })
        .mockResolvedValueOnce(null);

      const prismaMock = {
        user: {
          findUnique: userFindUnique,
        },
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);
      const found = await repo.findErasureStatusByUserId("user-uuid-status");

      expect(found).toEqual({
        erasureRequestedAt: requestedAt,
        erasureScheduledAt: scheduledAt,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
      });

      expect(userFindUnique).toHaveBeenNthCalledWith(1, {
        where: { id: "user-uuid-status" },
        select: {
          erasureRequestedAt: true,
          erasureScheduledAt: true,
          erasureCancelledAt: true,
          erasureCompletedAt: true,
        },
      });

      await expect(
        repo.findErasureStatusByUserId("missing-user-id"),
      ).resolves.toBeNull();
    });
  });

  describe("cancelAccountErasure", () => {
    it("restores ACTIVE status for verified pending erasure, clears erasureScheduledAt, and preserves BLOCKED status", async () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const scheduledAt = new Date("2027-01-06T18:00:00.000Z");
      const cancelledAt = new Date("2026-12-28T10:00:00.000Z");

      const txQueryRaw = jest
        .fn()
        .mockResolvedValueOnce([
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            blocked_at: null,
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: scheduledAt,
            erasure_cancelled_at: null,
            erasure_completed_at: null,
          },
        ])
        .mockResolvedValueOnce([
          {
            status: PrismaAccountStatus.BLOCKED,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            blocked_at: new Date("2026-12-12T00:00:00.000Z"),
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: scheduledAt,
            erasure_cancelled_at: null,
            erasure_completed_at: null,
          },
        ]);

      const txUserUpdate = jest
        .fn()
        .mockResolvedValueOnce({
          id: "u-active",
          status: PrismaAccountStatus.ACTIVE,
          erasureCancelledAt: cancelledAt,
        })
        .mockResolvedValueOnce({
          id: "u-blocked",
          status: PrismaAccountStatus.BLOCKED,
          erasureCancelledAt: cancelledAt,
        });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);

      await expect(
        repo.cancelAccountErasure({ userId: "u-active", cancelledAt }),
      ).resolves.toEqual({
        userId: "u-active",
        accountStatus: AccountStatus.ACTIVE,
        erasureCancelledAt: cancelledAt,
      });

      expect(txUserUpdate).toHaveBeenNthCalledWith(1, {
        where: { id: "u-active" },
        data: {
          status: PrismaAccountStatus.ACTIVE,
          erasureCancelledAt: cancelledAt,
          erasureScheduledAt: null,
        },
        select: {
          id: true,
          status: true,
          erasureCancelledAt: true,
        },
      });

      await expect(
        repo.cancelAccountErasure({ userId: "u-blocked", cancelledAt }),
      ).resolves.toEqual({
        userId: "u-blocked",
        accountStatus: AccountStatus.BLOCKED,
        erasureCancelledAt: cancelledAt,
      });

      expect(txUserUpdate).toHaveBeenNthCalledWith(2, {
        where: { id: "u-blocked" },
        data: {
          status: PrismaAccountStatus.BLOCKED,
          erasureCancelledAt: cancelledAt,
          erasureScheduledAt: null,
        },
        select: {
          id: true,
          status: true,
          erasureCancelledAt: true,
        },
      });
    });

    it("rejects missing user, expired grace period, completed erasure, or already cancelled erasure", async () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const futureScheduled = new Date("2027-01-06T18:00:00.000Z");
      const pastScheduled = new Date("2026-12-27T18:00:00.000Z");
      const cancelledAt = new Date("2026-12-28T10:00:00.000Z");

      const snapshots: Array<Array<Record<string, unknown>>> = [
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            blocked_at: null,
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: pastScheduled,
            erasure_cancelled_at: null,
            erasure_completed_at: null,
          },
        ],
        [
          {
            status: PrismaAccountStatus.INACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            blocked_at: null,
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: futureScheduled,
            erasure_cancelled_at: null,
            erasure_completed_at: new Date("2026-12-20T00:00:00.000Z"),
          },
        ],
        [
          {
            status: PrismaAccountStatus.ACTIVE,
            email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
            blocked_at: null,
            erasure_requested_at: requestedAt,
            erasure_scheduled_at: null,
            erasure_cancelled_at: new Date("2026-12-10T00:00:00.000Z"),
            erasure_completed_at: null,
          },
        ],
        [],
      ];

      const txUserUpdate = jest.fn();
      const txQueryRaw = jest.fn().mockImplementation(() => {
        return Promise.resolve(snapshots.shift() ?? []);
      });

      const prismaMock = {
        $transaction: jest.fn(
          async (
            cb: (tx: {
              $queryRaw: typeof txQueryRaw;
              user: { update: typeof txUserUpdate };
            }) => Promise<unknown>,
          ) => cb({ $queryRaw: txQueryRaw, user: { update: txUserUpdate } }),
        ),
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);

      await expect(
        repo.cancelAccountErasure({ userId: "u1", cancelledAt }),
      ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);
      await expect(
        repo.cancelAccountErasure({ userId: "u2", cancelledAt }),
      ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);
      await expect(
        repo.cancelAccountErasure({ userId: "u3", cancelledAt }),
      ).rejects.toBeInstanceOf(ErasureCancellationExpiredException);
      await expect(
        repo.cancelAccountErasure({ userId: "u4", cancelledAt }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);
      expect(txUserUpdate).not.toHaveBeenCalled();
    });

    it("enforces bounded tx options, sets PG-level timeouts, and rolls back cleanly when confirmReservation returns false", async () => {
      const requestedAt = new Date("2026-12-07T18:00:00.000Z");
      const futureScheduled = new Date("2027-01-06T18:00:00.000Z");
      const cancelledAt = new Date("2026-12-28T10:00:00.000Z");

      const txExecuteRaw = jest.fn().mockResolvedValue(1);
      const txUserUpdate = jest.fn();
      const txQueryRaw = jest.fn().mockResolvedValue([
        {
          status: PrismaAccountStatus.INACTIVE,
          email_verified_at: new Date("2026-12-01T00:00:00.000Z"),
          blocked_at: null,
          erasure_requested_at: requestedAt,
          erasure_scheduled_at: futureScheduled,
          erasure_cancelled_at: null,
          erasure_completed_at: null,
        },
      ]);

      const txSpy = jest.fn(
        async (
          cb: (tx: {
            $executeRaw: typeof txExecuteRaw;
            $queryRaw: typeof txQueryRaw;
            user: { update: typeof txUserUpdate };
          }) => Promise<unknown>,
        ) =>
          cb({
            $executeRaw: txExecuteRaw,
            $queryRaw: txQueryRaw,
            user: { update: txUserUpdate },
          }),
      );

      const prismaMock = {
        $transaction: txSpy,
      } as unknown as PrismaService;

      const repo = new PrismaUserRepository(prismaMock);
      const confirmReservation = jest.fn().mockResolvedValue(false);

      await expect(
        repo.cancelAccountErasure({
          userId: "u-lost-lease",
          cancelledAt,
          confirmReservation,
        }),
      ).rejects.toBeInstanceOf(VerificationTokenInvalidException);

      expect(txExecuteRaw).toHaveBeenCalledTimes(1);
      expect(confirmReservation).toHaveBeenCalledTimes(1);
      expect(txUserUpdate).not.toHaveBeenCalled();
      expect(txSpy).toHaveBeenCalledWith(expect.any(Function), {
        maxWait: 5_000,
        timeout: 10_000,
      });
    });
  });
});
