import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import type {
  PlayerDiscoveryItemResponseDto,
  PublicPlayerProfileResponseDto,
} from "../../src/presentation/http/dto/player-profile-dtos";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryPlayerProfileRepository } from "../fakes/in-memory-player-profile.repository";
import type { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface PaginatedEnvelope<T> extends SuccessEnvelope<T> {
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

describe("Public Player Profile & Player Discovery Endpoints (e2e)", () => {
  const requesterId = DEFAULT_TEST_USER_ID;
  const player1Id = "550e8400-e29b-41d4-a716-446655440001";
  const player2Id = "550e8400-e29b-41d4-a716-446655440002";
  const hiddenId = "550e8400-e29b-41d4-a716-446655440003";
  const blockedId = "550e8400-e29b-41d4-a716-446655440004";
  const inactiveId = "550e8400-e29b-41d4-a716-446655440005";

  const posCmId = "550e8400-e29b-41d4-a716-446655440101";
  const posStId = "550e8400-e29b-41d4-a716-446655440102";
  const posGkId = "550e8400-e29b-41d4-a716-446655440103";
  const skillDribId = "550e8400-e29b-41d4-a716-446655440201";
  const skillPassId = "550e8400-e29b-41d4-a716-446655440202";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let userBlockRepository: InMemoryUserBlockRepository;
  let playerProfileRepository: InMemoryPlayerProfileRepository;
  let requester: InMemoryStoredUser;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    userBlockRepository = ctx.userBlockRepository;
    playerProfileRepository = ctx.playerProfileRepository;

    requester = userRepository.seed(
      buildStoredUser({
        id: requesterId,
        email: "requester@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        userName: "req_scout",
        displayName: "Requester Scout",
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: player1Id,
        email: "p1-private@example.com",
        passwordHash: "$argon2id$secret-p1",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        blockedAt: new Date("2026-12-09T00:00:00.000Z"),
        profile: {
          id: "prof-p1",
          userId: player1Id,
          userName: "arjun_ernakulam",
          displayName: "Arjun Menon",
          phoneNo: "+919876540001",
          dateOfBirth: new Date("2001-04-12T00:00:00.000Z"),
          profileImage: "public/users/p1/avatar.webp",
          bio: "Creative CM",
          location: "Kochi",
        },
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: player2Id,
        email: "p2-private@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "prof-p2",
          userId: player2Id,
          userName: "vishnu_kozhikode",
          displayName: "Vishnu Striker",
          profileImage: null,
          bio: "Clinical finisher",
          location: "Kozhikode",
        },
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: hiddenId,
        email: "hidden@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        userName: "hidden_player",
        displayName: "Hidden Player",
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: blockedId,
        email: "blocked@example.com",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        userName: "blocked_player",
        displayName: "Blocked Player",
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: inactiveId,
        email: "inactive@example.com",
        status: AccountStatus.INACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        userName: "inactive_player",
        displayName: "Inactive Player",
      }),
    );

    playerProfileRepository.seedPosition({
      id: posCmId,
      name: "Central Midfielder",
      code: "CM",
    });
    playerProfileRepository.seedPosition({
      id: posStId,
      name: "Striker",
      code: "ST",
    });
    playerProfileRepository.seedPosition({
      id: posGkId,
      name: "Goalkeeper",
      code: "GK",
    });
    playerProfileRepository.seedSkill({ id: skillDribId, name: "Dribbling" });
    playerProfileRepository.seedSkill({
      id: skillPassId,
      name: "Short Passing",
    });

    await playerProfileRepository.createProfile({
      userId: player1Id,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [{ positionId: posCmId, isPrimary: true }],
      skillIds: [skillDribId, skillPassId],
    });
    await playerProfileRepository.createProfile({
      userId: player2Id,
      experienceYears: 7,
      district: KeralaDistrict.Kozhikode,
      isDiscoverable: true,
      positions: [{ positionId: posStId, isPrimary: true }],
      skillIds: [skillPassId],
    });
    await playerProfileRepository.createProfile({
      userId: hiddenId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: false,
      positions: [{ positionId: posCmId, isPrimary: true }],
      skillIds: [skillDribId],
    });
    await playerProfileRepository.createProfile({
      userId: blockedId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [{ positionId: posCmId, isPrimary: true }],
      skillIds: [skillDribId],
    });
    await playerProfileRepository.createProfile({
      userId: inactiveId,
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [{ positionId: posCmId, isPrimary: true }],
      skillIds: [skillDribId],
    });

    await userBlockRepository.createBlock({
      blockerUserId: blockedId,
      blockedUserId: requesterId,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("requires authentication and ACTIVE status for public player profile and discovery", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/players/${player1Id}/profile`)
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/players/discover")
      .expect(401);

    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });
    requester.status = AccountStatus.INACTIVE;

    await request(app.getHttpServer())
      .get("/api/v1/players/discover")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
  });

  it("retrieves public player profile without private fields or currentClub and returns 404 for hidden/blocked/ineligible/missing", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    const res = await request(app.getHttpServer())
      .get(`/api/v1/players/${player1Id}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const body = res.body as SuccessEnvelope<PublicPlayerProfileResponseDto>;
    expect(body.data).toMatchObject({
      userId: player1Id,
      userName: "arjun_ernakulam",
      displayName: "Arjun Menon",
      profileImage:
        "https://trytrial-test-public.s3.us-east-1.amazonaws.com/public/users/p1/avatar.webp",
      bio: "Creative CM",
      location: "Kochi",
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
    });
    expect(body.data.currentClub).toBeNull();

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("p1-private@example.com");
    expect(serialized).not.toContain("+919876540001");
    expect(serialized).not.toContain("2001-04-12");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("blockedAt");

    // Non-discoverable, blocked, inactive, and missing all return uniform 404
    for (const id of [
      hiddenId,
      blockedId,
      inactiveId,
      "550e8400-e29b-41d4-a716-446655449999",
    ]) {
      const notFoundRes = await request(app.getHttpServer())
        .get(`/api/v1/players/${id}/profile`)
        .set("Authorization", `Bearer ${token}`)
        .expect(404);
      expect((notFoundRes.body as ErrorResponseBody).error.code).toBe(
        "PLAYER_PROFILE_NOT_FOUND",
      );
    }

    // Invalid UUID rejected with 400 VALIDATION_ERROR
    const invalidRes = await request(app.getHttpServer())
      .get("/api/v1/players/not-a-uuid/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(400);
    expect((invalidRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("discovers players across all filters, enforces ANY positions/skills & UserBlock privacy, paginates, and validates queries", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    // Unfiltered returns only the 2 eligible discoverable players (excludes hidden, blocked, inactive)
    const allRes = await request(app.getHttpServer())
      .get("/api/v1/players/discover")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    const allBody =
      allRes.body as PaginatedEnvelope<PlayerDiscoveryItemResponseDto[]>;
    expect(allBody.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 2,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    expect(allBody.data.map((item) => item.userId).sort()).toEqual(
      [player1Id, player2Id].sort(),
    );

    // Filter by ANY positions (CM,ST) + district + name + experience range
    const filteredRes = await request(app.getHttpServer())
      .get("/api/v1/players/discover")
      .query({
        q: "MENON",
        positions: `${posCmId},${posStId}`,
        skills: `${skillDribId},${skillPassId}`,
        minExperience: 2,
        maxExperience: 5,
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 10,
      })
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    const filteredBody =
      filteredRes.body as PaginatedEnvelope<PlayerDiscoveryItemResponseDto[]>;
    expect(filteredBody.data).toHaveLength(1);
    expect(filteredBody.data[0]?.userId).toBe(player1Id);

    // Empty discovery result
    const emptyRes = await request(app.getHttpServer())
      .get("/api/v1/players/discover")
      .query({ positions: posGkId })
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(
      (emptyRes.body as PaginatedEnvelope<PlayerDiscoveryItemResponseDto[]>)
        .data,
    ).toEqual([]);
    expect(
      (emptyRes.body as PaginatedEnvelope<PlayerDiscoveryItemResponseDto[]>)
        .pagination.totalPages,
    ).toBe(0);

    // Invalid query parameters rejected with 400 VALIDATION_ERROR
    for (const badQuery of [
      { q: "   " },
      { positions: "not-a-uuid" },
      { skills: "" },
      { minExperience: -1 },
      { maxExperience: "2.5" },
      { minExperience: 6, maxExperience: 3 },
      { district: "Mumbai" },
      { page: 0 },
      { limit: 51 },
      { clubId: "not-a-uuid" },
      { unknownFilter: "550e8400-e29b-41d4-a716-446655440999" },
    ]) {
      const badRes = await request(app.getHttpServer())
        .get("/api/v1/players/discover")
        .query(badQuery)
        .set("Authorization", `Bearer ${token}`)
        .expect(400);
      expect((badRes.body as ErrorResponseBody).error.code).toBe(
        "VALIDATION_ERROR",
      );
    }
  });
});
