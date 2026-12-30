import {
  AccountStatus as PrismaAccountStatus,
  KeralaDistrict as PrismaKeralaDistrict,
  Prisma,
} from "../../../generated/prisma/client";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import {
  DuplicatePlayerPositionException,
  DuplicatePlayerSkillException,
  PlayerPositionNotFoundException,
  PlayerProfileAlreadyExistsException,
  PlayerProfileNotFoundException,
  PlayerSkillNotFoundException,
  PositionNotFoundException,
  PrimaryPositionConflictException,
  SkillNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { PrismaService } from "../database/prisma/prisma.service";
import { PrismaPlayerProfileRepository } from "./prisma-player-profile.repository";

describe("PrismaPlayerProfileRepository", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const profileId = "550e8400-e29b-41d4-a716-446655440010";
  const posId1 = "550e8400-e29b-41d4-a716-446655440021";
  const skillId1 = "550e8400-e29b-41d4-a716-446655440031";
  const now = new Date("2026-12-29T10:00:00.000Z");

  let txMock: {
    $queryRaw: jest.Mock;
    position: { findMany: jest.Mock; findUnique: jest.Mock };
    skill: { findMany: jest.Mock; findUnique: jest.Mock };
    playerProfile: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
    playerPosition: {
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
      findMany: jest.Mock;
      deleteMany: jest.Mock;
    };
    playerSkill: {
      create: jest.Mock;
      findMany: jest.Mock;
      deleteMany: jest.Mock;
    };
  };
  let prismaMock: {
    $transaction: jest.Mock;
    playerProfile: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
    };
    position: { findMany: jest.Mock };
    skill: { findMany: jest.Mock };
  };
  let repository: PrismaPlayerProfileRepository;

  beforeEach(() => {
    txMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: profileId }]),
      position: { findMany: jest.fn(), findUnique: jest.fn() },
      skill: { findMany: jest.fn(), findUnique: jest.fn() },
      playerProfile: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      playerPosition: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
      playerSkill: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
      },
    };
    prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
      playerProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      position: { findMany: jest.fn() },
      skill: { findMany: jest.fn() },
    };
    repository = new PrismaPlayerProfileRepository(
      prismaMock as unknown as PrismaService,
    );
  });

  it("creates profile and maps P2002 on user_id to PlayerProfileAlreadyExistsException", async () => {
    txMock.playerProfile.create.mockResolvedValueOnce({
      id: profileId,
      userId,
      experienceYears: 3,
      district: PrismaKeralaDistrict.Ernakulam,
      isDiscoverable: true,
      createdAt: now,
      updatedAt: now,
      positions: [],
      skills: [],
    });

    const created = await repository.createProfile({
      userId,
      experienceYears: 3,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });
    expect(created.id).toBe(profileId);
    expect(created.district).toBe(KeralaDistrict.Ernakulam);

    txMock.playerProfile.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: { target: ["user_id"] },
      }),
    );
    await expect(
      repository.createProfile({
        userId,
        experienceYears: null,
        district: null,
        isDiscoverable: true,
        positions: [],
        skillIds: [],
      }),
    ).rejects.toBeInstanceOf(PlayerProfileAlreadyExistsException);
  });

  it("maps P2025 on updateOwnProfileByUserId and updateVisibilityByUserId to null", async () => {
    const p2025 = new Prisma.PrismaClientKnownRequestError("Not found", {
      code: "P2025",
      clientVersion: "7.10.1",
    });
    prismaMock.playerProfile.update
      .mockRejectedValueOnce(p2025)
      .mockRejectedValueOnce(p2025);

    await expect(
      repository.updateOwnProfileByUserId(userId, { experienceYears: 2 }),
    ).resolves.toBeNull();
    await expect(
      repository.updateVisibilityByUserId(userId, false),
    ).resolves.toBeNull();
  });

  it("handles addOwnPosition primary replacement, missing profile/position, duplicate, and partial index conflict", async () => {
    txMock.position.findUnique.mockResolvedValue({ id: posId1 });
    txMock.playerPosition.findUnique.mockResolvedValue(null);
    txMock.playerPosition.findMany.mockResolvedValue([
      {
        id: "ppos-1",
        positionId: posId1,
        isPrimary: true,
        position: { name: "Midfielder", code: "CM" },
      },
    ]);

    const added = await repository.addOwnPosition({
      userId,
      positionId: posId1,
      isPrimary: true,
    });
    expect(txMock.playerPosition.updateMany).toHaveBeenCalledWith({
      where: { playerProfileId: profileId, isPrimary: true },
      data: { isPrimary: false },
    });
    expect(added).toHaveLength(1);

    txMock.$queryRaw.mockResolvedValueOnce([]);
    await expect(
      repository.addOwnPosition({ userId, positionId: posId1, isPrimary: false }),
    ).rejects.toBeInstanceOf(PlayerProfileNotFoundException);

    txMock.position.findUnique.mockResolvedValueOnce(null);
    await expect(
      repository.addOwnPosition({ userId, positionId: posId1, isPrimary: false }),
    ).rejects.toBeInstanceOf(PositionNotFoundException);

    txMock.playerPosition.findUnique.mockResolvedValueOnce({ id: "existing" });
    await expect(
      repository.addOwnPosition({ userId, positionId: posId1, isPrimary: false }),
    ).rejects.toBeInstanceOf(DuplicatePlayerPositionException);

    txMock.playerPosition.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: {
          driverAdapterError: {
            cause: {
              constraint: {
                index: "player_positions_one_primary_per_player_idx",
              },
            },
          },
        },
      }),
    );
    await expect(
      repository.addOwnPosition({ userId, positionId: posId1, isPrimary: true }),
    ).rejects.toBeInstanceOf(PrimaryPositionConflictException);
  });

  it("handles removeOwnPosition and skill add/remove error mappings", async () => {
    txMock.playerPosition.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      repository.removeOwnPosition({ userId, positionId: posId1 }),
    ).rejects.toBeInstanceOf(PlayerPositionNotFoundException);

    txMock.skill.findUnique.mockResolvedValueOnce(null);
    await expect(
      repository.addOwnSkill({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(SkillNotFoundException);

    txMock.skill.findUnique.mockResolvedValueOnce({ id: skillId1 });
    txMock.playerSkill.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002",
        clientVersion: "7.10.1",
      }),
    );
    await expect(
      repository.addOwnSkill({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(DuplicatePlayerSkillException);

    txMock.playerSkill.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      repository.removeOwnSkill({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(PlayerSkillNotFoundException);
  });

  it("queries public player profile with ACTIVE, isDiscoverable, and bidirectional UserBlock none guards", async () => {
    const requesterUserId = "550e8400-e29b-41d4-a716-446655440099";
    prismaMock.playerProfile.findFirst.mockResolvedValueOnce({
      userId,
      experienceYears: 4,
      district: PrismaKeralaDistrict.Ernakulam,
      isDiscoverable: true,
      createdAt: now,
      updatedAt: now,
      positions: [],
      skills: [],
      user: {
        profile: {
          userName: "arjun_cm",
          displayName: "Arjun CM",
          profileImage: "public/users/u1/avatar.webp",
          bio: "Midfielder",
          location: "Kochi",
        },
      },
    });

    const found = await repository.findPublicPlayerProfile({
      requesterUserId,
      targetUserId: userId,
    });

    expect(found?.userName).toBe("arjun_cm");
    expect(prismaMock.playerProfile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId,
          AND: [{ OR: [{ isDiscoverable: true }] }],
          user: {
            status: PrismaAccountStatus.ACTIVE,
            erasureCompletedAt: null,
            blockedUsers: { none: { blockedUserId: requesterUserId } },
            blockedByUsers: { none: { blockerUserId: requesterUserId } },
          },
        },
      }),
    );
  });

  it("builds discovery filters with ANY positions/skills, experience range, district, and deterministic ordering", async () => {
    const requesterUserId = "550e8400-e29b-41d4-a716-446655440099";
    txMock.playerProfile.findMany.mockResolvedValueOnce([]);
    txMock.playerProfile.count.mockResolvedValueOnce(0);

    await repository.discoverPlayers({
      requesterUserId,
      q: "arjun",
      positionIds: [posId1],
      skillIds: [skillId1],
      minExperience: 2,
      maxExperience: 6,
      district: KeralaDistrict.Ernakulam,
      page: 1,
      limit: 20,
    });

    expect(txMock.playerProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isDiscoverable: true,
          user: {
            status: PrismaAccountStatus.ACTIVE,
            erasureCompletedAt: null,
            blockedUsers: { none: { blockedUserId: requesterUserId } },
            blockedByUsers: { none: { blockerUserId: requesterUserId } },
            profile: {
              OR: [
                { userName: { contains: "arjun", mode: "insensitive" } },
                { displayName: { contains: "arjun", mode: "insensitive" } },
              ],
            },
          },
          district: PrismaKeralaDistrict.Ernakulam,
          experienceYears: { gte: 2, lte: 6 },
          positions: { some: { positionId: { in: [posId1] } } },
          skills: { some: { skillId: { in: [skillId1] } } },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: 0,
        take: 20,
      }),
    );
  });
});
