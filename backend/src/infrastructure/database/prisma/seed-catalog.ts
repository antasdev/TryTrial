import { ConfigService } from "@nestjs/config";
import { PrismaService } from "./prisma.service";
import { loadAdminSeedEnv } from "./seed-admin";

export interface CatalogPositionSeed {
  readonly name: string;
  readonly code: string;
}

export const INITIAL_POSITIONS: readonly CatalogPositionSeed[] = [
  { name: "Goalkeeper", code: "GK" },
  { name: "Center Back", code: "CB" },
  { name: "Left Back", code: "LB" },
  { name: "Right Back", code: "RB" },
  { name: "Wing Back", code: "WB" },
  { name: "Defensive Midfielder", code: "CDM" },
  { name: "Central Midfielder", code: "CM" },
  { name: "Attacking Midfielder", code: "CAM" },
  { name: "Left Winger", code: "LW" },
  { name: "Right Winger", code: "RW" },
  { name: "Striker", code: "ST" },
] as const;

export const INITIAL_SKILLS: readonly string[] = [
  "First Touch",
  "Dribbling",
  "Short Passing",
  "Long Passing",
  "Crossing",
  "Finishing",
  "Set Pieces",
  "Tackling",
  "Interceptions",
  "Heading",
  "Shot Stopping",
  "Distribution",
  "Positioning",
  "Vision",
  "Pressing",
  "Pace",
  "Stamina",
  "Physical Strength",
] as const;

export interface UpdatedPositionReport {
  code: string;
  previousName: string;
  newName: string;
  id: string;
}

export interface CatalogSeedSummary {
  positionsCreated: number;
  positionsUpdated: number;
  positionsUnchanged: number;
  positionsTotal: number;
  updatedPositions: UpdatedPositionReport[];
  skillsCreated: number;
  skillsUnchanged: number;
  skillsTotal: number;
}

export interface SeedCatalogOptions {
  positions?: readonly CatalogPositionSeed[];
  skills?: readonly string[];
  logger?: Pick<Console, "info" | "warn">;
}

const CATALOG_SEED_TX_MAX_WAIT_MS = 10_000;
const CATALOG_SEED_TX_TIMEOUT_MS = 30_000;

/**
 * Idempotently upserts the initial Position (by unique code) and Skill
 * (by unique name) catalogs inside a single PostgreSQL transaction,
 * preserving existing UUIDs and foreign-key relationships.
 */
export async function seedCatalog(
  prismaService: PrismaService,
  options: SeedCatalogOptions = {},
): Promise<CatalogSeedSummary> {
  const positions = options.positions ?? INITIAL_POSITIONS;
  const skills = options.skills ?? INITIAL_SKILLS;
  const log = options.logger ?? console;

  const summary: CatalogSeedSummary = {
    positionsCreated: 0,
    positionsUpdated: 0,
    positionsUnchanged: 0,
    positionsTotal: positions.length,
    updatedPositions: [],
    skillsCreated: 0,
    skillsUnchanged: 0,
    skillsTotal: skills.length,
  };

  await prismaService.$transaction(
    async (tx) => {
      const existingPositions = await tx.position.findMany({
        where: { code: { in: positions.map((p) => p.code) } },
        select: { id: true, name: true, code: true },
      });
      const existingPositionsByCode = new Map(
        existingPositions.map((row) => [row.code, row]),
      );

      for (const item of positions) {
        const existing = existingPositionsByCode.get(item.code) ?? null;
        const nameChanged = existing !== null && existing.name !== item.name;
        const saved = await tx.position.upsert({
          where: { code: item.code },
          update: nameChanged ? { name: item.name } : {},
          create: { name: item.name, code: item.code },
          select: { id: true, name: true, code: true },
        });

        if (!existing) {
          summary.positionsCreated += 1;
        } else if (nameChanged) {
          summary.positionsUpdated += 1;
          summary.updatedPositions.push({
            code: item.code,
            previousName: existing.name,
            newName: item.name,
            id: saved.id,
          });
        } else {
          summary.positionsUnchanged += 1;
        }
      }

      const existingSkills = await tx.skill.findMany({
        where: { name: { in: [...skills] } },
        select: { id: true, name: true },
      });
      const existingSkillsByName = new Map(
        existingSkills.map((row) => [row.name, row]),
      );

      for (const skillName of skills) {
        const existing = existingSkillsByName.get(skillName) ?? null;

        await tx.skill.upsert({
          where: { name: skillName },
          update: {},
          create: { name: skillName },
          select: { id: true, name: true },
        });

        if (!existing) {
          summary.skillsCreated += 1;
        } else {
          summary.skillsUnchanged += 1;
        }
      }
    },
    {
      maxWait: CATALOG_SEED_TX_MAX_WAIT_MS,
      timeout: CATALOG_SEED_TX_TIMEOUT_MS,
    },
  );

  for (const updated of summary.updatedPositions) {
    log.warn(
      `[CATALOG SEED] Updated position code=${updated.code} id=${updated.id}: "${updated.previousName}" -> "${updated.newName}"`,
    );
  }

  return summary;
}

export async function runCatalogSeedCli(): Promise<CatalogSeedSummary> {
  loadAdminSeedEnv();

  const configService = new ConfigService(process.env);
  const prismaService = new PrismaService(configService);

  try {
    prismaService.onModuleInit();
    await prismaService.$connect();

    const summary = await seedCatalog(prismaService);

    console.info(
      `[CATALOG SEED] positions(created=${summary.positionsCreated}, updated=${summary.positionsUpdated}, unchanged=${summary.positionsUnchanged}, total=${summary.positionsTotal}) skills(created=${summary.skillsCreated}, unchanged=${summary.skillsUnchanged}, total=${summary.skillsTotal})`,
    );

    return summary;
  } finally {
    await prismaService.$disconnect();
  }
}

if (require.main === module) {
  runCatalogSeedCli().catch((error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to seed Position and Skill catalogs.";
    console.error(`[CATALOG SEED ERROR] ${message}`);
    process.exit(1);
  });
}
