import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  AccountStatus as PrismaAccountStatus,
  KeralaDistrict,
  Prisma,
  UserRole as PrismaUserRole,
} from "../../generated/prisma/client";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { resolveSafePgTestEnv } from "../helpers/pg-test-env";

jest.setTimeout(30_000);

interface PgColumnInfo {
  data_type: string;
}

interface PgNameRow {
  name: string;
}

const EXPECTED_KERALA_DISTRICTS: readonly KeralaDistrict[] = [
  KeralaDistrict.Kasaragod,
  KeralaDistrict.Kannur,
  KeralaDistrict.Wayanad,
  KeralaDistrict.Kozhikode,
  KeralaDistrict.Malappuram,
  KeralaDistrict.Palakkad,
  KeralaDistrict.Thrissur,
  KeralaDistrict.Ernakulam,
  KeralaDistrict.Idukki,
  KeralaDistrict.Kottayam,
  KeralaDistrict.Alappuzha,
  KeralaDistrict.Pathanamthitta,
  KeralaDistrict.Kollam,
  KeralaDistrict.Thiruvananthapuram,
];

function extractPgErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

describe("Module 2 Database Foundation (Real PostgreSQL Integration)", () => {
  let prismaService: PrismaService;

  const createdUserIds = new Set<string>();
  const createdPlayerProfileIds = new Set<string>();
  const createdPositionIds = new Set<string>();
  const createdSkillIds = new Set<string>();

  const uniqueToken = (prefix: string): string => {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    return `pg_m2_${prefix}_${suffix}`.toLowerCase();
  };

  async function createTestUser(prefix: string): Promise<{
    userId: string;
    email: string;
    userName: string;
  }> {
    const token = uniqueToken(prefix);
    const email = `${token}@example.com`;
    const userName = token.slice(0, 50);

    const created = await prismaService.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$test$m2hash",
          role: PrismaUserRole.USER,
          status: PrismaAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });

      await tx.userProfile.create({
        data: {
          userId: user.id,
          userName,
          displayName: `Test Player ${prefix}`,
        },
      });

      return user;
    });

    createdUserIds.add(created.id);
    return { userId: created.id, email, userName };
  }

  async function createBareUser(prefix: string): Promise<string> {
    const token = uniqueToken(prefix);
    const user = await prismaService.user.create({
      data: {
        email: `${token}@example.com`,
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.ACTIVE,
      },
      select: { id: true },
    });

    createdUserIds.add(user.id);
    return user.id;
  }

  async function createTestPlayerProfile(
    userId: string,
    overrides?: Partial<{
      experienceYears: number | null;
      district: KeralaDistrict | null;
      isDiscoverable: boolean;
    }>,
  ) {
    const profile = await prismaService.playerProfile.create({
      data: {
        userId,
        ...(overrides?.experienceYears !== undefined
          ? { experienceYears: overrides.experienceYears }
          : {}),
        ...(overrides?.district !== undefined
          ? { district: overrides.district }
          : {}),
        ...(overrides?.isDiscoverable !== undefined
          ? { isDiscoverable: overrides.isDiscoverable }
          : {}),
      },
    });

    createdPlayerProfileIds.add(profile.id);
    return profile;
  }

  async function createTestPosition(prefix: string) {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const position = await prismaService.position.create({
      data: {
        name: `Test Position ${prefix} ${suffix}`,
        code: `T${suffix}`.slice(0, 20).toUpperCase(),
      },
    });

    createdPositionIds.add(position.id);
    return position;
  }

  async function createTestSkill(prefix: string) {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
    const skill = await prismaService.skill.create({
      data: {
        name: `Test Skill ${prefix} ${suffix}`,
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
  });

  afterEach(async () => {
    const userIds = Array.from(createdUserIds);
    const playerProfileIds = Array.from(createdPlayerProfileIds);
    const positionIds = Array.from(createdPositionIds);
    const skillIds = Array.from(createdSkillIds);

    if (
      userIds.length === 0 &&
      playerProfileIds.length === 0 &&
      positionIds.length === 0 &&
      skillIds.length === 0
    ) {
      return;
    }

    try {
      await prismaService.$transaction(async (tx) => {
        if (userIds.length > 0) {
          await tx.userBlock.deleteMany({
            where: {
              OR: [
                { blockerUserId: { in: userIds } },
                { blockedUserId: { in: userIds } },
              ],
            },
          });
        }

        const profileWhereClauses: Prisma.PlayerProfileWhereInput[] = [];
        if (playerProfileIds.length > 0) {
          profileWhereClauses.push({ id: { in: playerProfileIds } });
        }
        if (userIds.length > 0) {
          profileWhereClauses.push({ userId: { in: userIds } });
        }

        if (profileWhereClauses.length > 0) {
          const matchingProfiles = await tx.playerProfile.findMany({
            where: { OR: profileWhereClauses },
            select: { id: true },
          });
          const targetProfileIds = matchingProfiles.map((row) => row.id);

          if (targetProfileIds.length > 0) {
            await tx.playerPosition.deleteMany({
              where: { playerProfileId: { in: targetProfileIds } },
            });
            await tx.playerSkill.deleteMany({
              where: { playerProfileId: { in: targetProfileIds } },
            });
            await tx.playerProfile.deleteMany({
              where: { id: { in: targetProfileIds } },
            });
          }
        }

        if (positionIds.length > 0) {
          await tx.position.deleteMany({
            where: { id: { in: positionIds } },
          });
        }

        if (skillIds.length > 0) {
          await tx.skill.deleteMany({
            where: { id: { in: skillIds } },
          });
        }

        if (userIds.length > 0) {
          await tx.externalAuthIdentity.deleteMany({
            where: { userId: { in: userIds } },
          });
          await tx.userProfile.deleteMany({
            where: { userId: { in: userIds } },
          });
          await tx.user.deleteMany({
            where: { id: { in: userIds } },
          });
        }
      });
    } finally {
      createdUserIds.clear();
      createdPlayerProfileIds.clear();
      createdPositionIds.clear();
      createdSkillIds.clear();
    }
  });

  afterAll(async () => {
    if (prismaService) {
      await prismaService.onModuleDestroy();
    }
  });

  describe("0. PostgreSQL schema metadata verification", () => {
    it("verifies partial unique index, check constraints, integer column, and discovery indexes exist in PostgreSQL", async () => {
      const constraints = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT conname::text AS name
        FROM pg_constraint
        WHERE conname IN (
          'player_profiles_experience_years_non_negative_chk',
          'user_blocks_no_self_block_chk'
        )
        ORDER BY conname ASC
      `;

      expect(constraints.map((row) => row.name)).toEqual([
        "player_profiles_experience_years_non_negative_chk",
        "user_blocks_no_self_block_chk",
      ]);

      const indexes = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT indexname::text AS name
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'player_positions_one_primary_per_player_idx',
            'player_profiles_district_idx',
            'player_profiles_is_discoverable_idx',
            'player_profiles_is_discoverable_district_idx',
            'player_profiles_is_discoverable_experience_years_idx',
            'user_blocks_blocked_user_id_idx'
          )
        ORDER BY indexname ASC
      `;

      expect(indexes.map((row) => row.name)).toEqual([
        "player_positions_one_primary_per_player_idx",
        "player_profiles_district_idx",
        "player_profiles_is_discoverable_district_idx",
        "player_profiles_is_discoverable_experience_years_idx",
        "player_profiles_is_discoverable_idx",
        "user_blocks_blocked_user_id_idx",
      ]);

      const columns = await prismaService.$queryRaw<PgColumnInfo[]>`
        SELECT data_type::text AS data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'player_profiles'
          AND column_name = 'experience_years'
      `;

      expect(columns).toEqual([{ data_type: "integer" }]);

      const enumValues = await prismaService.$queryRaw<PgNameRow[]>`
        SELECT e.enumlabel::text AS name
        FROM pg_enum e
        JOIN pg_type t ON e.enumtypid = t.oid
        WHERE t.typname = 'KeralaDistrict'
        ORDER BY e.enumsortorder ASC
      `;

      expect(enumValues.map((row) => row.name)).toEqual(
        EXPECTED_KERALA_DISTRICTS,
      );
    });
  });

  describe("1. PlayerProfile tests", () => {
    it("creates a PlayerProfile for an existing User with default isDiscoverable=true and enforces 1:1 user uniqueness", async () => {
      const user1 = await createTestUser("pp-one");
      const user2 = await createTestUser("pp-two");

      const profile1 = await createTestPlayerProfile(user1.userId);
      expect(profile1).toMatchObject({
        id: expect.any(String) as string,
        userId: user1.userId,
        experienceYears: null,
        district: null,
        isDiscoverable: true,
      });

      await expect(
        prismaService.playerProfile.create({
          data: { userId: user1.userId },
        }),
      ).rejects.toThrow();

      const profile2 = await createTestPlayerProfile(user2.userId, {
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: false,
      });
      expect(profile2.userId).toBe(user2.userId);
      expect(profile2.experienceYears).toBe(4);
      expect(profile2.district).toBe(KeralaDistrict.Ernakulam);
      expect(profile2.isDiscoverable).toBe(false);
    });

    it("accepts integer experienceYears >= 0, rejects negative values, and rejects decimal values", async () => {
      const userZero = await createTestUser("exp-zero");
      const userPos = await createTestUser("exp-pos");
      const userNeg = await createTestUser("exp-neg");
      const userDec = await createTestUser("exp-dec");

      const zeroProfile = await createTestPlayerProfile(userZero.userId, {
        experienceYears: 0,
      });
      expect(zeroProfile.experienceYears).toBe(0);

      const posProfile = await createTestPlayerProfile(userPos.userId, {
        experienceYears: 12,
      });
      expect(posProfile.experienceYears).toBe(12);

      let negativeError: unknown;
      try {
        await prismaService.playerProfile.create({
          data: {
            userId: userNeg.userId,
            experienceYears: -1,
          },
        });
      } catch (error) {
        negativeError = error;
      }
      expect(negativeError).toBeDefined();
      expect(extractPgErrorMessage(negativeError)).toContain(
        "player_profiles_experience_years_non_negative_chk",
      );

      await expect(
        prismaService.$executeRaw`
          INSERT INTO "player_profiles" ("id", "user_id", "experience_years", "updated_at")
          VALUES (${randomUUID()}::uuid, ${userDec.userId}::uuid, ${"2.5"}::integer, NOW())
        `,
      ).rejects.toThrow(/invalid input syntax for type integer/i);
    });

    it("accepts every approved KeralaDistrict enum value and rejects unapproved districts in PostgreSQL", async () => {
      const sampleUser = await createTestUser("district-all");
      const sampleProfile = await createTestPlayerProfile(sampleUser.userId, {
        district: KeralaDistrict.Thiruvananthapuram,
      });
      expect(sampleProfile.district).toBe(KeralaDistrict.Thiruvananthapuram);

      for (const district of EXPECTED_KERALA_DISTRICTS) {
        const updated = await prismaService.playerProfile.update({
          where: { id: sampleProfile.id },
          data: { district },
        });
        expect(updated.district).toBe(district);
      }

      const invalidDistrictUser = await createTestUser("district-invalid");
      await expect(
        prismaService.$executeRaw`
          INSERT INTO "player_profiles" ("id", "user_id", "district", "updated_at")
          VALUES (${randomUUID()}::uuid, ${invalidDistrictUser.userId}::uuid, ${"Mumbai"}::"KeralaDistrict", NOW())
        `,
      ).rejects.toThrow(/KeralaDistrict/);
    });
  });

  describe("2. PlayerPosition tests", () => {
    it("enforces Position name/code uniqueness, multi-position assignment, unique pair constraint, and sharing across players", async () => {
      const user1 = await createTestUser("pos-u1");
      const user2 = await createTestUser("pos-u2");
      const profile1 = await createTestPlayerProfile(user1.userId);
      const profile2 = await createTestPlayerProfile(user2.userId);

      const pos1 = await createTestPosition("cm");
      const pos2 = await createTestPosition("lw");

      await expect(
        prismaService.position.create({
          data: { name: pos1.name, code: `OTHER_${pos1.code}`.slice(0, 20) },
        }),
      ).rejects.toThrow();

      await expect(
        prismaService.position.create({
          data: { name: `${pos1.name} Duplicate`, code: pos1.code },
        }),
      ).rejects.toThrow();

      const p1Pos1 = await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile1.id,
          positionId: pos1.id,
          isPrimary: false,
        },
      });
      const p1Pos2 = await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile1.id,
          positionId: pos2.id,
          isPrimary: false,
        },
      });
      expect(p1Pos1.id).not.toBe(p1Pos2.id);

      await expect(
        prismaService.playerPosition.create({
          data: {
            playerProfileId: profile1.id,
            positionId: pos1.id,
            isPrimary: false,
          },
        }),
      ).rejects.toThrow();

      const p2Pos1 = await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile2.id,
          positionId: pos1.id,
          isPrimary: true,
        },
      });
      expect(p2Pos1.positionId).toBe(pos1.id);
      expect(p2Pos1.isPrimary).toBe(true);
    });

    it("enforces at most one primary position per player via partial unique index and allows unset-then-set transitions", async () => {
      const user = await createTestUser("pos-primary");
      const profile = await createTestPlayerProfile(user.userId);
      const posA = await createTestPosition("st");
      const posB = await createTestPosition("rw");

      const first = await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile.id,
          positionId: posA.id,
          isPrimary: true,
        },
      });
      expect(first.isPrimary).toBe(true);

      let secondPrimaryError: unknown;
      try {
        await prismaService.playerPosition.create({
          data: {
            playerProfileId: profile.id,
            positionId: posB.id,
            isPrimary: true,
          },
        });
      } catch (error) {
        secondPrimaryError = error;
      }
      expect(secondPrimaryError).toBeInstanceOf(
        Prisma.PrismaClientKnownRequestError,
      );
      expect(
        (secondPrimaryError as Prisma.PrismaClientKnownRequestError).code,
      ).toBe("P2002");

      let rawPrimaryError: unknown;
      try {
        await prismaService.$executeRaw`
          INSERT INTO "player_positions" ("id", "player_profile_id", "position_id", "is_primary", "updated_at")
          VALUES (${randomUUID()}::uuid, ${profile.id}::uuid, ${posB.id}::uuid, true, NOW())
        `;
      } catch (error) {
        rawPrimaryError = error;
      }
      expect(rawPrimaryError).toBeDefined();
      expect(extractPgErrorMessage(rawPrimaryError)).toContain(
        "player_positions_one_primary_per_player_idx",
      );

      const secondNonPrimary = await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile.id,
          positionId: posB.id,
          isPrimary: false,
        },
      });

      await expect(
        prismaService.playerPosition.update({
          where: { id: secondNonPrimary.id },
          data: { isPrimary: true },
        }),
      ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);

      await prismaService.$transaction(async (tx) => {
        await tx.playerPosition.update({
          where: { id: first.id },
          data: { isPrimary: false },
        });
        await tx.playerPosition.update({
          where: { id: secondNonPrimary.id },
          data: { isPrimary: true },
        });
      });

      const assignments = await prismaService.playerPosition.findMany({
        where: { playerProfileId: profile.id },
      });
      expect(assignments.find((row) => row.id === first.id)?.isPrimary).toBe(
        false,
      );
      expect(
        assignments.find((row) => row.id === secondNonPrimary.id)?.isPrimary,
      ).toBe(true);

      // Zero primary positions is also permitted
      await prismaService.playerPosition.update({
        where: { id: secondNonPrimary.id },
        data: { isPrimary: false },
      });
      const zeroPrimaryCount = await prismaService.playerPosition.count({
        where: { playerProfileId: profile.id, isPrimary: true },
      });
      expect(zeroPrimaryCount).toBe(0);
    });

    it("enforces Cascade delete from PlayerProfile and Restrict delete from Position", async () => {
      const user = await createTestUser("pos-fk");
      const profile = await createTestPlayerProfile(user.userId);
      const position = await createTestPosition("gk");

      await prismaService.playerPosition.create({
        data: {
          playerProfileId: profile.id,
          positionId: position.id,
          isPrimary: true,
        },
      });

      await expect(
        prismaService.position.delete({ where: { id: position.id } }),
      ).rejects.toThrow();

      await prismaService.playerProfile.delete({ where: { id: profile.id } });
      createdPlayerProfileIds.delete(profile.id);

      const remainingLinks = await prismaService.playerPosition.count({
        where: { positionId: position.id },
      });
      expect(remainingLinks).toBe(0);
    });
  });

  describe("3. PlayerSkill tests", () => {
    it("allows multiple skills per player, rejects duplicate assignments, shares skills across players, and enforces FK rules", async () => {
      const user1 = await createTestUser("skill-u1");
      const user2 = await createTestUser("skill-u2");
      const profile1 = await createTestPlayerProfile(user1.userId);
      const profile2 = await createTestPlayerProfile(user2.userId);

      const skill1 = await createTestSkill("dribbling");
      const skill2 = await createTestSkill("passing");

      await expect(
        prismaService.skill.create({ data: { name: skill1.name } }),
      ).rejects.toThrow();

      await prismaService.playerSkill.create({
        data: { playerProfileId: profile1.id, skillId: skill1.id },
      });
      await prismaService.playerSkill.create({
        data: { playerProfileId: profile1.id, skillId: skill2.id },
      });

      await expect(
        prismaService.playerSkill.create({
          data: { playerProfileId: profile1.id, skillId: skill1.id },
        }),
      ).rejects.toThrow();

      await prismaService.playerSkill.create({
        data: { playerProfileId: profile2.id, skillId: skill1.id },
      });

      await expect(
        prismaService.skill.delete({ where: { id: skill2.id } }),
      ).rejects.toThrow();

      await prismaService.playerProfile.delete({ where: { id: profile1.id } });
      createdPlayerProfileIds.delete(profile1.id);

      const profile1SkillsCount = await prismaService.playerSkill.count({
        where: { playerProfileId: profile1.id },
      });
      const profile2SkillsCount = await prismaService.playerSkill.count({
        where: { playerProfileId: profile2.id },
      });
      expect(profile1SkillsCount).toBe(0);
      expect(profile2SkillsCount).toBe(1);
    });
  });

  describe("4. UserBlock tests", () => {
    it("supports directional blocks, rejects duplicates, allows reverse blocks, rejects self-blocks, and allows blocking multiple users", async () => {
      const userA = await createTestUser("blk-a");
      const userB = await createTestUser("blk-b");
      const userC = await createTestUser("blk-c");

      const blockAB = await prismaService.userBlock.create({
        data: {
          blockerUserId: userA.userId,
          blockedUserId: userB.userId,
        },
      });
      expect(blockAB.blockedAt).toBeInstanceOf(Date);

      await expect(
        prismaService.userBlock.create({
          data: {
            blockerUserId: userA.userId,
            blockedUserId: userB.userId,
          },
        }),
      ).rejects.toThrow();

      const blockBA = await prismaService.userBlock.create({
        data: {
          blockerUserId: userB.userId,
          blockedUserId: userA.userId,
        },
      });
      expect(blockBA.id).not.toBe(blockAB.id);

      const blockAC = await prismaService.userBlock.create({
        data: {
          blockerUserId: userA.userId,
          blockedUserId: userC.userId,
        },
      });
      expect(blockAC.blockedUserId).toBe(userC.userId);

      let selfBlockError: unknown;
      try {
        await prismaService.userBlock.create({
          data: {
            blockerUserId: userA.userId,
            blockedUserId: userA.userId,
          },
        });
      } catch (error) {
        selfBlockError = error;
      }
      expect(selfBlockError).toBeDefined();
      expect(extractPgErrorMessage(selfBlockError)).toContain(
        "user_blocks_no_self_block_chk",
      );
    });

    it("enforces onDelete: Restrict on PlayerProfile -> User and onDelete: Cascade on UserBlock -> User", async () => {
      const bareUser1 = await createBareUser("fk-bare-1");
      const bareUser2 = await createBareUser("fk-bare-2");
      const profileOwner = await createTestUser("fk-pp-owner");
      await createTestPlayerProfile(profileOwner.userId);

      await expect(
        prismaService.user.delete({ where: { id: profileOwner.userId } }),
      ).rejects.toThrow();

      await prismaService.userBlock.createMany({
        data: [
          { blockerUserId: bareUser1, blockedUserId: bareUser2 },
          { blockerUserId: bareUser2, blockedUserId: bareUser1 },
        ],
      });

      await prismaService.user.delete({ where: { id: bareUser1 } });
      createdUserIds.delete(bareUser1);

      const remainingBlocks = await prismaService.userBlock.count({
        where: {
          OR: [{ blockerUserId: bareUser1 }, { blockedUserId: bareUser1 }],
        },
      });
      expect(remainingBlocks).toBe(0);
    });
  });

  describe("5. Regression verification for existing User and UserProfile", () => {
    it("creates and queries User and UserProfile normally without PlayerProfile or UserBlock", async () => {
      const created = await createTestUser("reg-existing");

      const persistedUser = await prismaService.user.findUnique({
        where: { id: created.userId },
        include: {
          profile: true,
          playerProfile: true,
          blockedUsers: true,
          blockedByUsers: true,
        },
      });

      expect(persistedUser).not.toBeNull();
      expect(persistedUser?.email).toBe(created.email);
      expect(persistedUser?.profile?.userName).toBe(created.userName);
      expect(persistedUser?.playerProfile).toBeNull();
      expect(persistedUser?.blockedUsers).toEqual([]);
      expect(persistedUser?.blockedByUsers).toEqual([]);
    });
  });
});
