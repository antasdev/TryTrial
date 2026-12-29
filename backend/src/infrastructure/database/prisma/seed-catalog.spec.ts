import type { PrismaService } from "./prisma.service";
import {
  INITIAL_POSITIONS,
  INITIAL_SKILLS,
  seedCatalog,
} from "./seed-catalog";

describe("seed-catalog", () => {
  it("defines 11 unique valid Positions and 18 unique valid Skills matching schema constraints", () => {
    expect(INITIAL_POSITIONS).toHaveLength(11);
    expect(INITIAL_SKILLS).toHaveLength(18);

    const posCodes = new Set(INITIAL_POSITIONS.map((p) => p.code.toLowerCase()));
    const posNames = new Set(INITIAL_POSITIONS.map((p) => p.name.toLowerCase()));
    expect(posCodes.size).toBe(INITIAL_POSITIONS.length);
    expect(posNames.size).toBe(INITIAL_POSITIONS.length);

    for (const pos of INITIAL_POSITIONS) {
      expect(pos.name.length).toBeGreaterThan(0);
      expect(pos.name.length).toBeLessThanOrEqual(100);
      expect(pos.code.length).toBeGreaterThan(0);
      expect(pos.code.length).toBeLessThanOrEqual(20);
      expect(pos.code).toBe(pos.code.toUpperCase());
    }

    const skillNames = new Set(INITIAL_SKILLS.map((s) => s.toLowerCase()));
    expect(skillNames.size).toBe(INITIAL_SKILLS.length);
    for (const skill of INITIAL_SKILLS) {
      expect(skill.length).toBeGreaterThan(0);
      expect(skill.length).toBeLessThanOrEqual(100);
    }
  });

  it("upserts positions by code and skills by name and logs name updates clearly", async () => {
    const positionUpsert = jest.fn(
      ({
        create,
        update,
      }: {
        create: { name: string; code: string };
        update: { name?: string };
      }) =>
        Promise.resolve({
          id: "pos-id-2",
          code: create.code,
          name: typeof update.name === "string" ? update.name : create.name,
        }),
    );
    const positionFindMany = jest.fn().mockResolvedValue([
      { id: "pos-id-2", code: "CB", name: "Old CB" },
      { id: "pos-id-3", code: "LB", name: "Left Back" },
    ]);

    const skillUpsert = jest.fn(({ create }: { create: { name: string } }) =>
      Promise.resolve({
        id: "skill-id-1",
        name: create.name,
      }),
    );
    const skillFindMany = jest
      .fn()
      .mockResolvedValue([{ id: "skill-id-2", name: "Dribbling" }]);

    const prismaMock = {
      $transaction: jest.fn(
        (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            position: {
              findMany: positionFindMany,
              upsert: positionUpsert,
            },
            skill: {
              findMany: skillFindMany,
              upsert: skillUpsert,
            },
          }),
      ),
    } as unknown as PrismaService;

    const logger = { info: jest.fn(), warn: jest.fn() };

    const summary = await seedCatalog(prismaMock, {
      positions: [
        { name: "Goalkeeper", code: "GK" },
        { name: "Center Back", code: "CB" },
        { name: "Left Back", code: "LB" },
      ],
      skills: ["First Touch", "Dribbling"],
      logger,
    });

    expect(summary).toEqual({
      positionsCreated: 1,
      positionsUpdated: 1,
      positionsUnchanged: 1,
      positionsTotal: 3,
      updatedPositions: [
        {
          code: "CB",
          previousName: "Old CB",
          newName: "Center Back",
          id: "pos-id-2",
        },
      ],
      skillsCreated: 1,
      skillsUnchanged: 1,
      skillsTotal: 2,
    });

    expect(positionUpsert).toHaveBeenNthCalledWith(1, {
      where: { code: "GK" },
      update: {},
      create: { name: "Goalkeeper", code: "GK" },
      select: { id: true, name: true, code: true },
    });
    expect(positionUpsert).toHaveBeenNthCalledWith(2, {
      where: { code: "CB" },
      update: { name: "Center Back" },
      create: { name: "Center Back", code: "CB" },
      select: { id: true, name: true, code: true },
    });
    expect(skillUpsert).toHaveBeenCalledWith({
      where: { name: "Dribbling" },
      update: {},
      create: { name: "Dribbling" },
      select: { id: true, name: true },
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('code=CB id=pos-id-2: "Old CB" -> "Center Back"'),
    );
  });
});
