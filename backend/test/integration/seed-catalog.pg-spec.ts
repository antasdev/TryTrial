import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import {
  INITIAL_POSITIONS,
  INITIAL_SKILLS,
  seedCatalog,
} from "../../src/infrastructure/database/prisma/seed-catalog";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

describe("Catalog Seeding (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;

  const createdUserIds = new Set<string>();
  const createdPositionCodes = new Set<string>();
  const createdSkillNames = new Set<string>();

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
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const posCodes = Array.from(createdPositionCodes);
    const skillNames = Array.from(createdSkillNames);

    if (
      userIds.length === 0 &&
      posCodes.length === 0 &&
      skillNames.length === 0
    ) {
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

          await tx.userProfile.deleteMany({
            where: { userId: { in: userIds } },
          });
          await tx.user.deleteMany({
            where: { id: { in: userIds } },
          });
        }

        if (posCodes.length > 0) {
          await tx.position.deleteMany({
            where: { code: { in: posCodes } },
          });
        }

        if (skillNames.length > 0) {
          await tx.skill.deleteMany({
            where: { name: { in: skillNames } },
          });
        }
      });
    } finally {
      createdUserIds.clear();
      createdPositionCodes.clear();
      createdSkillNames.clear();
    }
  });

  afterAll(async () => {
    if (prismaService) {
      await prismaService.onModuleDestroy();
    }
  });

  function trackApprovedCatalog(): void {
    for (const pos of INITIAL_POSITIONS) {
      createdPositionCodes.add(pos.code);
    }
    for (const skill of INITIAL_SKILLS) {
      createdSkillNames.add(skill);
    }
  }

  it("creates all approved positions & skills on first run, is idempotent on second run, preserves UUIDs & FKs", async () => {
    trackApprovedCatalog();

    const firstSummary = await seedCatalog(prismaService);
    expect(firstSummary).toEqual({
      positionsCreated: INITIAL_POSITIONS.length,
      positionsUpdated: 0,
      positionsUnchanged: 0,
      positionsTotal: INITIAL_POSITIONS.length,
      updatedPositions: [],
      skillsCreated: INITIAL_SKILLS.length,
      skillsUnchanged: 0,
      skillsTotal: INITIAL_SKILLS.length,
    });

    const positionsAfterFirst = await prismaService.position.findMany({
      where: { code: { in: INITIAL_POSITIONS.map((p) => p.code) } },
      orderBy: { code: "asc" },
    });
    const skillsAfterFirst = await prismaService.skill.findMany({
      where: { name: { in: [...INITIAL_SKILLS] } },
      orderBy: { name: "asc" },
    });
    expect(positionsAfterFirst).toHaveLength(INITIAL_POSITIONS.length);
    expect(skillsAfterFirst).toHaveLength(INITIAL_SKILLS.length);

    // Attach PlayerPosition and PlayerSkill FK relationships before re-running seed
    const token = `pg_seed_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const user = await prismaService.user.create({
      data: {
        email: `${token}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });
    createdUserIds.add(user.id);

    const playerProfile = await prismaService.playerProfile.create({
      data: { userId: user.id },
      select: { id: true },
    });

    const cmPosition = positionsAfterFirst.find((p) => p.code === "CM")!;
    const passingSkill = skillsAfterFirst.find(
      (s) => s.name === "Short Passing",
    )!;

    await prismaService.playerPosition.create({
      data: {
        playerProfileId: playerProfile.id,
        positionId: cmPosition.id,
        isPrimary: true,
      },
    });
    await prismaService.playerSkill.create({
      data: {
        playerProfileId: playerProfile.id,
        skillId: passingSkill.id,
      },
    });

    // Second execution creates zero duplicates
    const secondSummary = await seedCatalog(prismaService);
    expect(secondSummary).toEqual({
      positionsCreated: 0,
      positionsUpdated: 0,
      positionsUnchanged: INITIAL_POSITIONS.length,
      positionsTotal: INITIAL_POSITIONS.length,
      updatedPositions: [],
      skillsCreated: 0,
      skillsUnchanged: INITIAL_SKILLS.length,
      skillsTotal: INITIAL_SKILLS.length,
    });

    const positionsAfterSecond = await prismaService.position.findMany({
      where: { code: { in: INITIAL_POSITIONS.map((p) => p.code) } },
      orderBy: { code: "asc" },
    });
    const skillsAfterSecond = await prismaService.skill.findMany({
      where: { name: { in: [...INITIAL_SKILLS] } },
      orderBy: { name: "asc" },
    });

    // Position and Skill UUIDs remain completely unchanged
    expect(positionsAfterSecond.map((p) => ({ id: p.id, code: p.code }))).toEqual(
      positionsAfterFirst.map((p) => ({ id: p.id, code: p.code })),
    );
    expect(skillsAfterSecond.map((s) => ({ id: s.id, name: s.name }))).toEqual(
      skillsAfterFirst.map((s) => ({ id: s.id, name: s.name })),
    );

    // Existing PlayerPosition & PlayerSkill FKs remain valid
    const reloadedProfile = await prismaService.playerProfile.findUnique({
      where: { id: playerProfile.id },
      include: { positions: true, skills: true },
    });
    expect(reloadedProfile?.positions[0]?.positionId).toBe(cmPosition.id);
    expect(reloadedProfile?.skills[0]?.skillId).toBe(passingSkill.id);
  });

  it("updates Position name cleanly by code without changing UUID and rolls back transaction on failure", async () => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
    const codeA = `T1_${suffix}`;
    const codeB = `T2_${suffix}`;
    const skillName = `Test Seed Skill ${suffix}`;
    createdPositionCodes.add(codeA);
    createdPositionCodes.add(codeB);
    createdSkillNames.add(skillName);

    const existingPos = await prismaService.position.create({
      data: { name: `Legacy Name ${suffix}`, code: codeA },
    });

    const warnSpy = jest.fn();
    const updateSummary = await seedCatalog(prismaService, {
      positions: [{ name: `Updated Name ${suffix}`, code: codeA }],
      skills: [],
      logger: { info: jest.fn(), warn: warnSpy },
    });

    expect(updateSummary.positionsUpdated).toBe(1);
    expect(updateSummary.updatedPositions).toEqual([
      {
        code: codeA,
        previousName: `Legacy Name ${suffix}`,
        newName: `Updated Name ${suffix}`,
        id: existingPos.id,
      },
    ]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(`code=${codeA} id=${existingPos.id}`),
    );

    const reloaded = await prismaService.position.findUnique({
      where: { code: codeA },
    });
    expect(reloaded?.id).toBe(existingPos.id);
    expect(reloaded?.name).toBe(`Updated Name ${suffix}`);

    // Duplicate unique name across different codes forces failure mid-transaction -> rolls back codeB and skillName
    await expect(
      seedCatalog(prismaService, {
        positions: [
          { name: `Rollback Candidate ${suffix}`, code: codeB },
          { name: `Updated Name ${suffix}`, code: `T3_${suffix}` }, // collides on positions_name_key with codeA
        ],
        skills: [skillName],
      }),
    ).rejects.toThrow();

    expect(
      await prismaService.position.findUnique({ where: { code: codeB } }),
    ).toBeNull();
    expect(
      await prismaService.skill.findUnique({ where: { name: skillName } }),
    ).toBeNull();
  });
});
