import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import {
  AddPlayerPositionRequestSchema,
  AddPlayerSkillRequestSchema,
  CreatePlayerProfileRequestSchema,
  DiscoverPlayersQuerySchema,
  PlayerUserIdParamsSchema,
  PositionIdParamsSchema,
  SkillIdParamsSchema,
  UpdateOwnPlayerProfileRequestSchema,
  UpdatePlayerVisibilityRequestSchema,
} from "./player-profile-dtos";

describe("PlayerProfile DTO schemas", () => {
  const uuid1 = "550E8400-E29B-41D4-A716-446655440001";
  const uuid1Lower = "550e8400-e29b-41d4-a716-446655440001";
  const uuid2 = "550e8400-e29b-41d4-a716-446655440002";

  it("validates CreatePlayerProfileRequestSchema and rejects fractional experience, invalid district, duplicate IDs, and multiple primaries", () => {
    expect(
      CreatePlayerProfileRequestSchema.parse({
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [
          { positionId: uuid1, isPrimary: true },
          { positionId: uuid2 },
        ],
        skillIds: [uuid1],
      }),
    ).toEqual({
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [
        { positionId: uuid1Lower, isPrimary: true },
        { positionId: uuid2, isPrimary: false },
      ],
      skillIds: [uuid1Lower],
    });

    for (const invalid of [
      { experienceYears: 2.5 },
      { experienceYears: -1 },
      { experienceYears: "3" },
      { district: "Kochi" },
      { positions: [{ positionId: uuid1 }, { positionId: uuid1Lower }] },
      {
        positions: [
          { positionId: uuid1, isPrimary: true },
          { positionId: uuid2, isPrimary: true },
        ],
      },
      { skillIds: [uuid1, uuid1Lower] },
      { userId: uuid1 },
    ]) {
      expect(() => CreatePlayerProfileRequestSchema.parse(invalid)).toThrow();
    }
  });

  it("validates UpdateOwnPlayerProfileRequestSchema and rejects empty update or fractional experience", () => {
    expect(
      UpdateOwnPlayerProfileRequestSchema.parse({
        experienceYears: 0,
        district: null,
      }),
    ).toEqual({ experienceYears: 0, district: null });

    expect(() => UpdateOwnPlayerProfileRequestSchema.parse({})).toThrow();
    expect(() =>
      UpdateOwnPlayerProfileRequestSchema.parse({ experienceYears: 1.25 }),
    ).toThrow();
  });

  it("validates visibility, position, skill, and param schemas", () => {
    expect(
      UpdatePlayerVisibilityRequestSchema.parse({ isDiscoverable: false }),
    ).toEqual({ isDiscoverable: false });
    expect(
      AddPlayerPositionRequestSchema.parse({ positionId: uuid1 }),
    ).toEqual({ positionId: uuid1Lower, isPrimary: false });
    expect(PositionIdParamsSchema.parse({ positionId: uuid1 })).toEqual({
      positionId: uuid1Lower,
    });
    expect(AddPlayerSkillRequestSchema.parse({ skillId: uuid1 })).toEqual({
      skillId: uuid1Lower,
    });
    expect(SkillIdParamsSchema.parse({ skillId: uuid1 })).toEqual({
      skillId: uuid1Lower,
    });

    expect(() =>
      PositionIdParamsSchema.parse({ positionId: "bad-uuid" }),
    ).toThrow();
    expect(() => SkillIdParamsSchema.parse({ skillId: "bad-uuid" })).toThrow();
    expect(() =>
      PlayerUserIdParamsSchema.parse({ userId: "bad-uuid" }),
    ).toThrow();
    expect(PlayerUserIdParamsSchema.parse({ userId: uuid1 })).toEqual({
      userId: uuid1Lower,
    });
  });

  it("validates DiscoverPlayersQuerySchema defaults, CSV/array UUIDs, range, and rejects malformed inputs", () => {
    expect(DiscoverPlayersQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
    });

    expect(
      DiscoverPlayersQuerySchema.parse({
        q: "  rahul  ",
        positions: `${uuid1},${uuid2}`,
        skills: [uuid1, uuid2],
        minExperience: "2",
        maxExperience: "6",
        district: KeralaDistrict.Ernakulam,
        clubId: `  ${uuid1}  `,
        page: "2",
        limit: "10",
      }),
    ).toEqual({
      q: "rahul",
      positions: [uuid1Lower, uuid2],
      skills: [uuid1Lower, uuid2],
      minExperience: 2,
      maxExperience: 6,
      district: KeralaDistrict.Ernakulam,
      clubId: uuid1Lower,
      page: 2,
      limit: 10,
    });

    for (const invalid of [
      { q: "   " },
      { positions: "" },
      { positions: `${uuid1},not-a-uuid` },
      { skills: "" },
      { skills: "bad-uuid" },
      { minExperience: "-1" },
      { minExperience: "2.5" },
      { maxExperience: "abc" },
      { minExperience: "5", maxExperience: "2" },
      { district: "Mumbai" },
      { page: "0" },
      { limit: "51" },
      { clubId: "not-a-uuid" },
      { unknownField: uuid1Lower },
    ]) {
      expect(() => DiscoverPlayersQuerySchema.parse(invalid)).toThrow();
    }
  });
});
