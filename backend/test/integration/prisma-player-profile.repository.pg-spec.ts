import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import {
  DuplicatePlayerPositionException,
  DuplicatePlayerSkillException,
  PlayerPositionNotFoundException,
  PlayerProfileAlreadyExistsException,
  PlayerProfileNotFoundException,
  PlayerProfileValidationException,
  PlayerSkillNotFoundException,
  PositionNotFoundException,
  SkillNotFoundException,
} from "../../src/domain/exceptions/domain.exception";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { PrismaPlayerProfileRepository } from "../../src/infrastructure/repositories/prisma-player-profile.repository";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("PrismaPlayerProfileRepository (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;
  let repository: PrismaPlayerProfileRepository;

  const createdUserIds = new Set<string>();
  const createdPositionIds = new Set<string>();
  const createdSkillIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_pp_${prefix}_${suffix}`.toLowerCase();
  };

  async function createTestUser(prefix: string): Promise<string> {
    const token = uniqueToken(prefix);
    const user = await prismaService.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: `${token}@example.com`,
          passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$pphash",
          role: PrismaUserRole.USER,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });

      await tx.userProfile.create({
        data: {
          userId: created.id,
          userName: token.slice(0, 50),
          displayName: `Player ${prefix}`,
        },
      });

      return created;
    });

    createdUserIds.add(user.id);
    return user.id;
  }

  async function createCatalogPosition(namePrefix: string) {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const pos = await prismaService.position.create({
      data: {
        name: `PG Position ${namePrefix} ${suffix}`,
        code: `P${suffix}`.slice(0, 20).toUpperCase(),
      },
    });
    createdPositionIds.add(pos.id);
    return pos;
  }

  async function createCatalogSkill(namePrefix: string) {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
    const skill = await prismaService.skill.create({
      data: {
        name: `PG Skill ${namePrefix} ${suffix}`,
      },
    });
    createdSkillIds.add(skill.id);
    return skill;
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
    repository = new PrismaPlayerProfileRepository(prismaService);
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const posIds = Array.from(createdPositionIds);
    const skillIds = Array.from(createdSkillIds);

    if (userIds.length === 0 && posIds.length === 0 && skillIds.length === 0) {
      return;
    }

    try {
      await prismaService.$transaction(async (tx) => {
        if (userIds.length > 0) {
          const profiles = await tx.playerProfile.findMany({
            where: { userId: { in: userIds } },
            select: { id: true },
          });
          const profileIds = profiles.map((p) => p.id);

          if (profileIds.length > 0) {
            await tx.playerPosition.deleteMany({
              where: { playerProfileId: { in: profileIds } },
            });
            await tx.playerSkill.deleteMany({
              where: { playerProfileId: { in: profileIds } },
            });
            await tx.playerProfile.deleteMany({
              where: { id: { in: profileIds } },
            });
          }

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
        }

        if (posIds.length > 0) {
          await tx.position.deleteMany({ where: { id: { in: posIds } } });
        }

        if (skillIds.length > 0) {
          await tx.skill.deleteMany({ where: { id: { in: skillIds } } });
        }
      });
    } finally {
      createdUserIds.clear();
      createdPositionIds.clear();
      createdSkillIds.clear();
    }
  });

  afterAll(async () => {
    if (prismaService) {
      await prismaService.onModuleDestroy();
    }
  });

  it("creates, retrieves, updates, toggles visibility, and rejects duplicate PlayerProfile and invalid inputs", async () => {
    const userId = await createTestUser("crud");
    const pos = await createCatalogPosition("cm");
    const skill = await createCatalogSkill("dribbling");

    const created = await repository.createProfile({
      userId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [{ positionId: pos.id, isPrimary: true }],
      skillIds: [skill.id],
    });

    expect(created).toMatchObject({
      userId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [
        { positionId: pos.id, name: pos.name, code: pos.code, isPrimary: true },
      ],
      skills: [{ skillId: skill.id, name: skill.name }],
    });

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

    await expect(
      repository.createProfile({
        userId: await createTestUser("bad-exp"),
        experienceYears: 2.5,
        district: null,
        isDiscoverable: true,
        positions: [],
        skillIds: [],
      }),
    ).rejects.toBeInstanceOf(PlayerProfileValidationException);

    const own = await repository.findOwnProfileByUserId(userId);
    expect(own?.id).toBe(created.id);

    const updated = await repository.updateOwnProfileByUserId(userId, {
      experienceYears: 0,
      district: KeralaDistrict.Thiruvananthapuram,
    });
    expect(updated?.experienceYears).toBe(0);
    expect(updated?.district).toBe(KeralaDistrict.Thiruvananthapuram);

    await expect(
      repository.updateVisibilityByUserId(userId, false),
    ).resolves.toEqual({ isDiscoverable: false });

    const reloaded = await repository.findOwnProfileByUserId(userId);
    expect(reloaded?.isDiscoverable).toBe(false);
  });

  it("manages positions catalog, transactional primary replacement, rollback safety, ownership, and partial index protection", async () => {
    const userA = await createTestUser("pos-a");
    const userB = await createTestUser("pos-b");
    const pos1 = await createCatalogPosition("st");
    const pos2 = await createCatalogPosition("rw");
    const pos3 = await createCatalogPosition("gk");

    const catalog = await repository.listPositionsCatalog();
    expect(catalog.some((item) => item.id === pos1.id)).toBe(true);

    await expect(
      repository.addOwnPosition({
        userId: userA,
        positionId: pos1.id,
        isPrimary: true,
      }),
    ).rejects.toBeInstanceOf(PlayerProfileNotFoundException);

    const profileA = await repository.createProfile({
      userId: userA,
      experienceYears: 2,
      district: KeralaDistrict.Kozhikode,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });
    await repository.createProfile({
      userId: userB,
      experienceYears: 1,
      district: KeralaDistrict.Kollam,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });

    const afterFirst = await repository.addOwnPosition({
      userId: userA,
      positionId: pos1.id,
      isPrimary: true,
    });
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0].isPrimary).toBe(true);

    await expect(
      repository.addOwnPosition({
        userId: userA,
        positionId: pos1.id,
        isPrimary: false,
      }),
    ).rejects.toBeInstanceOf(DuplicatePlayerPositionException);

    await expect(
      repository.addOwnPosition({
        userId: userA,
        positionId: randomUUID(),
        isPrimary: false,
      }),
    ).rejects.toBeInstanceOf(PositionNotFoundException);

    // Assigning a new primary unsets the previous one atomically
    const afterSwap = await repository.addOwnPosition({
      userId: userA,
      positionId: pos2.id,
      isPrimary: true,
    });
    expect(afterSwap).toHaveLength(2);
    expect(afterSwap.find((p) => p.positionId === pos1.id)?.isPrimary).toBe(
      false,
    );
    expect(afterSwap.find((p) => p.positionId === pos2.id)?.isPrimary).toBe(
      true,
    );

    // Simulated transaction failure on create must roll back the unset of pos2
    const originalTx = prismaService.$transaction.bind(prismaService);
    const rollbackProxy = {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        originalTx(async (realTx) => {
          const wrappedTx = {
            $queryRaw: realTx.$queryRaw.bind(realTx),
            position: realTx.position,
            playerPosition: {
              findUnique: realTx.playerPosition.findUnique.bind(realTx),
              updateMany: realTx.playerPosition.updateMany.bind(realTx),
              create: () => {
                throw new Error("Simulated insert failure");
              },
              findMany: realTx.playerPosition.findMany.bind(realTx),
            },
          };
          return fn(wrappedTx);
        }),
    } as unknown as PrismaService;

    const rollbackRepo = new PrismaPlayerProfileRepository(rollbackProxy);
    await expect(
      rollbackRepo.addOwnPosition({
        userId: userA,
        positionId: pos3.id,
        isPrimary: true,
      }),
    ).rejects.toThrow("Simulated insert failure");

    const afterRollback = await repository.findOwnProfileByUserId(userA);
    expect(
      afterRollback?.positions.find((p) => p.positionId === pos2.id)?.isPrimary,
    ).toBe(true);
    expect(
      afterRollback?.positions.some((p) => p.positionId === pos3.id),
    ).toBe(false);

    // Database partial unique index still enforces at most one primary
    await expect(
      prismaService.playerPosition.create({
        data: {
          playerProfileId: profileA.id,
          positionId: pos3.id,
          isPrimary: true,
        },
      }),
    ).rejects.toThrow();

    // User B cannot remove User A's position
    await expect(
      repository.removeOwnPosition({ userId: userB, positionId: pos2.id }),
    ).rejects.toBeInstanceOf(PlayerPositionNotFoundException);

    const afterDelete = await repository.removeOwnPosition({
      userId: userA,
      positionId: pos2.id,
    });
    expect(afterDelete.map((p) => p.positionId)).toEqual([pos1.id]);
  });

  it("manages skills catalog, additions, duplicates, missing IDs, removals, and ownership", async () => {
    const userA = await createTestUser("sk-a");
    const userB = await createTestUser("sk-b");
    const skill1 = await createCatalogSkill("passing");
    const skill2 = await createCatalogSkill("heading");

    const catalog = await repository.listSkillsCatalog();
    expect(catalog.some((item) => item.id === skill1.id)).toBe(true);

    await repository.createProfile({
      userId: userA,
      experienceYears: 5,
      district: KeralaDistrict.Thrissur,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });
    await repository.createProfile({
      userId: userB,
      experienceYears: 2,
      district: KeralaDistrict.Kannur,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });

    const added = await repository.addOwnSkill({
      userId: userA,
      skillId: skill1.id,
    });
    expect(added.map((s) => s.skillId)).toEqual([skill1.id]);

    await expect(
      repository.addOwnSkill({ userId: userA, skillId: skill1.id }),
    ).rejects.toBeInstanceOf(DuplicatePlayerSkillException);

    await expect(
      repository.addOwnSkill({ userId: userA, skillId: randomUUID() }),
    ).rejects.toBeInstanceOf(SkillNotFoundException);

    await expect(
      repository.removeOwnSkill({ userId: userB, skillId: skill1.id }),
    ).rejects.toBeInstanceOf(PlayerSkillNotFoundException);

    await repository.addOwnSkill({ userId: userA, skillId: skill2.id });
    const afterRemove = await repository.removeOwnSkill({
      userId: userA,
      skillId: skill1.id,
    });
    expect(afterRemove.map((s) => s.skillId)).toEqual([skill2.id]);
  });

  describe("Public Player Profile & Player Discovery (Phase 2E)", () => {
    it("retrieves public PlayerProfile only when discoverable, ACTIVE, non-erased, and not blocked in either direction", async () => {
      const requester = await createTestUser("pub-req");
      const target = await createTestUser("pub-tgt");
      const pos = await createCatalogPosition("pub-cm");
      const skill = await createCatalogSkill("pub-vis");

      await repository.createProfile({
        userId: target,
        experienceYears: 5,
        district: KeralaDistrict.Kozhikode,
        isDiscoverable: true,
        positions: [{ positionId: pos.id, isPrimary: true }],
        skillIds: [skill.id],
      });

      const found = await repository.findPublicPlayerProfile({
        requesterUserId: requester,
        targetUserId: target,
      });
      expect(found).toMatchObject({
        userId: target,
        experienceYears: 5,
        district: KeralaDistrict.Kozhikode,
        isDiscoverable: true,
      });
      expect(found?.positions).toHaveLength(1);
      expect(found?.skills).toHaveLength(1);

      // Non-discoverable returns null
      await repository.updateVisibilityByUserId(target, false);
      await expect(
        repository.findPublicPlayerProfile({
          requesterUserId: requester,
          targetUserId: target,
        }),
      ).resolves.toBeNull();
      await repository.updateVisibilityByUserId(target, true);

      // Requester -> Target block hides target
      await prismaService.userBlock.create({
        data: { blockerUserId: requester, blockedUserId: target },
      });
      await expect(
        repository.findPublicPlayerProfile({
          requesterUserId: requester,
          targetUserId: target,
        }),
      ).resolves.toBeNull();
      await prismaService.userBlock.deleteMany({
        where: { blockerUserId: requester, blockedUserId: target },
      });

      // Target -> Requester block hides target
      await prismaService.userBlock.create({
        data: { blockerUserId: target, blockedUserId: requester },
      });
      await expect(
        repository.findPublicPlayerProfile({
          requesterUserId: requester,
          targetUserId: target,
        }),
      ).resolves.toBeNull();
      await prismaService.userBlock.deleteMany({
        where: { blockerUserId: target, blockedUserId: requester },
      });

      // Non-ACTIVE / erased user returns null
      await prismaService.user.update({
        where: { id: target },
        data: { status: PrismaAccountStatus.BLOCKED },
      });
      await expect(
        repository.findPublicPlayerProfile({
          requesterUserId: requester,
          targetUserId: target,
        }),
      ).resolves.toBeNull();

      await prismaService.user.update({
        where: { id: target },
        data: {
          status: PrismaAccountStatus.ACTIVE,
          erasureCompletedAt: new Date(),
        },
      });
      await expect(
        repository.findPublicPlayerProfile({
          requesterUserId: requester,
          targetUserId: target,
        }),
      ).resolves.toBeNull();
    });

    it("supports discovery filters (ANY positions/skills, name search, experience range, district, exclusions, and stable pagination)", async () => {
      const requester = await createTestUser("disc-req");
      const player1 = await createTestUser("disc-alpha");
      const player2 = await createTestUser("disc-beta");
      const playerHidden = await createTestUser("disc-hidden");
      const playerBlocked = await createTestUser("disc-blocked");
      const playerSuspended = await createTestUser("disc-susp");

      const posCm = await createCatalogPosition("disc-cm");
      const posSt = await createCatalogPosition("disc-st");
      const posGk = await createCatalogPosition("disc-gk");
      const skillDrib = await createCatalogSkill("disc-drib");
      const skillPass = await createCatalogSkill("disc-pass");

      // Player 1 matches BOTH posCm and posSt + BOTH skillDrib and skillPass (tests no duplicate rows!)
      await repository.createProfile({
        userId: player1,
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [
          { positionId: posCm.id, isPrimary: true },
          { positionId: posSt.id, isPrimary: false },
        ],
        skillIds: [skillDrib.id, skillPass.id],
      });
      await repository.createProfile({
        userId: player2,
        experienceYears: 6,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [{ positionId: posGk.id, isPrimary: true }],
        skillIds: [skillPass.id],
      });
      await repository.createProfile({
        userId: playerHidden,
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: false,
        positions: [{ positionId: posCm.id, isPrimary: true }],
        skillIds: [skillDrib.id],
      });
      await repository.createProfile({
        userId: playerBlocked,
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [{ positionId: posCm.id, isPrimary: true }],
        skillIds: [skillDrib.id],
      });
      await repository.createProfile({
        userId: playerSuspended,
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [{ positionId: posCm.id, isPrimary: true }],
        skillIds: [skillDrib.id],
      });

      await prismaService.userBlock.create({
        data: { blockerUserId: playerBlocked, blockedUserId: requester },
      });
      await prismaService.user.update({
        where: { id: playerSuspended },
        data: { status: PrismaAccountStatus.BLOCKED },
      });

      // ANY positions (posSt or posGk) matches player1 & player2 once each; excludes hidden/blocked/suspended
      const anyPosResult = await repository.discoverPlayers({
        requesterUserId: requester,
        positionIds: [posSt.id, posGk.id],
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 10,
      });
      expect(anyPosResult.totalItems).toBe(2);
      expect(anyPosResult.items.map((i) => i.userId).sort()).toEqual(
        [player1, player2].sort(),
      );

      // Combined AND filter: district + min/max experience + skill ANY + q name search
      const combined = await repository.discoverPlayers({
        requesterUserId: requester,
        q: "disc-alpha",
        positionIds: [posCm.id, posSt.id],
        skillIds: [skillDrib.id, skillPass.id],
        minExperience: 3,
        maxExperience: 4,
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 10,
      });
      expect(combined.totalItems).toBe(1);
      expect(combined.items).toHaveLength(1);
      expect(combined.items[0]?.userId).toBe(player1);

      // Equal updatedAt deterministic tie-breaking across pages
      const fixedTime = new Date("2026-12-29T12:00:00.000Z");
      await prismaService.playerProfile.updateMany({
        where: { userId: { in: [player1, player2] } },
        data: { updatedAt: fixedTime },
      });

      const tiedProfiles = await prismaService.playerProfile.findMany({
        where: { userId: { in: [player1, player2] } },
        orderBy: [{ id: "desc" }],
        select: { userId: true },
      });

      const page1 = await repository.discoverPlayers({
        requesterUserId: requester,
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 1,
      });
      const page2 = await repository.discoverPlayers({
        requesterUserId: requester,
        district: KeralaDistrict.Ernakulam,
        page: 2,
        limit: 1,
      });

      expect(page1.totalItems).toBe(2);
      expect(page2.totalItems).toBe(2);
      expect([page1.items[0]?.userId, page2.items[0]?.userId]).toEqual(
        tiedProfiles.map((p) => p.userId),
      );
    });
  });
});
