import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import {
  CreateClubRequestSchema,
  DiscoverClubsQuerySchema,
  UpdateClubRequestSchema,
} from "./club-dtos";

describe("Club DTO schemas", () => {
  const appId = "550E8400-E29B-41D4-A716-446655440000";

  it("validates and normalizes CreateClubRequestSchema and rejects invalid districts or unpaired media tokens", () => {
    const parsed = CreateClubRequestSchema.parse({
      applicationId: appId,
      name: "  Malabar Strikers FC  ",
      description: "  Community club  ",
      location: "  Calicut Beach  ",
      district: KeralaDistrict.Kozhikode,
      contactEmail: "  Club@Example.com  ",
      contactPhone: " +91 9876543210 ",
    });

    expect(parsed).toEqual({
      applicationId: appId.toLowerCase(),
      name: "Malabar Strikers FC",
      description: "Community club",
      location: "Calicut Beach",
      district: KeralaDistrict.Kozhikode,
      contactEmail: "club@example.com",
      contactPhone: "+91 9876543210",
    });

    for (const invalid of [
      {
        applicationId: appId,
        name: "FC",
        location: "Calicut",
        district: "Bengaluru",
      },
      {
        applicationId: "not-a-uuid",
        name: "Malabar FC",
        location: "Calicut",
        district: KeralaDistrict.Kozhikode,
      },
      {
        applicationId: appId,
        name: "Malabar FC",
        location: "Calicut",
        district: KeralaDistrict.Kozhikode,
        logoKey: "staging/users/u1/club-logos/a.webp",
      },
      {
        applicationId: appId,
        name: "Malabar FC",
        location: "Calicut",
        district: KeralaDistrict.Kozhikode,
        extra: "forbidden",
      },
    ]) {
      expect(CreateClubRequestSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("applies defaults and strict validation on DiscoverClubsQuerySchema", () => {
    expect(DiscoverClubsQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
    });

    expect(
      DiscoverClubsQuerySchema.parse({
        q: "  Malabar  ",
        district: KeralaDistrict.Ernakulam,
        page: "2",
        limit: "10",
        sortBy: "name",
        sortOrder: "asc",
      }),
    ).toEqual({
      q: "Malabar",
      district: KeralaDistrict.Ernakulam,
      page: 2,
      limit: 10,
      sortBy: "name",
      sortOrder: "asc",
    });

    for (const bad of [
      { district: "Invalid" },
      { page: "0" },
      { limit: "51" },
      { sortBy: "id" },
      { status: "INACTIVE" },
    ]) {
      expect(DiscoverClubsQuerySchema.safeParse(bad).success).toBe(false);
    }
  });

  it("rejects immutable name/district, empty payloads, and unpaired media tokens in UpdateClubRequestSchema", () => {
    expect(
      UpdateClubRequestSchema.parse({
        location: "  Marine Drive  ",
        logoKey: null,
      }),
    ).toEqual({
      location: "Marine Drive",
      logoKey: null,
    });

    for (const invalid of [
      {},
      { name: "Renamed FC" },
      { district: KeralaDistrict.Kannur },
      { logoKey: "staging/users/u1/club-logos/a.webp" },
      { logoUploadToken: "token-without-key" },
      { coverImageKey: "staging/users/u1/club-covers/a.webp" },
      { location: "Kochi", status: "INACTIVE" },
    ]) {
      expect(UpdateClubRequestSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
