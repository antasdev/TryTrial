import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type {
  PlayerPositionResponseDto,
  PlayerProfileResponseDto,
  PlayerSkillResponseDto,
  PositionCatalogResponseDto,
  SkillCatalogResponseDto,
} from "../../src/presentation/http/dto/player-profile-dtos";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryPlayerProfileRepository } from "../fakes/in-memory-player-profile.repository";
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

describe("Player Profile, Positions & Skills Endpoints (/api/v1/players/*) (e2e)", () => {
  const userAId = DEFAULT_TEST_USER_ID;
  const userBId = "550e8400-e29b-41d4-a716-446655440001";
  const posCmId = "550e8400-e29b-41d4-a716-446655440101";
  const posStId = "550e8400-e29b-41d4-a716-446655440102";
  const skillPassId = "550e8400-e29b-41d4-a716-446655440201";
  const skillDribId = "550e8400-e29b-41d4-a716-446655440202";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let playerProfileRepository: InMemoryPlayerProfileRepository;
  let userA: InMemoryStoredUser;
  let userB: InMemoryStoredUser;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    playerProfileRepository = ctx.playerProfileRepository;

    userA = userRepository.seed(
      buildStoredUser({
        id: userAId,
        email: "playera-secret@example.com",
        passwordHash: "$argon2id$secret-player-a",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          phoneNo: "+919876543210",
          dateOfBirth: new Date("2000-01-15T00:00:00.000Z"),
        },
      }),
    );

    userB = userRepository.seed(
      buildStoredUser({
        id: userBId,
        email: "playerb-secret@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        userName: "player_b",
        displayName: "Player B",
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
    playerProfileRepository.seedSkill({
      id: skillPassId,
      name: "Passing",
    });
    playerProfileRepository.seedSkill({
      id: skillDribId,
      name: "Dribbling",
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("rejects unauthenticated and non-ACTIVE callers across Player endpoints", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/players/positions")
      .expect(401);
    await request(app.getHttpServer())
      .get("/api/v1/players/skills")
      .expect(401);

    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });
    userA.status = AccountStatus.INACTIVE;

    await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(403);
  });

  it("creates, retrieves, updates, and toggles visibility on own PlayerProfile while rejecting invalid inputs and private leaks", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });

    await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(404);

    // Reject fractional, negative, and invalid district before repository access
    for (const invalidBody of [
      { experienceYears: 2.5 },
      { experienceYears: -1 },
      { district: "Mumbai" },
      { userId: userBId },
    ]) {
      const badRes = await request(app.getHttpServer())
        .post("/api/v1/players/profile")
        .set("Authorization", `Bearer ${tokenA}`)
        .send(invalidBody)
        .expect(400);
      expect((badRes.body as ErrorResponseBody).error.code).toBe(
        "VALIDATION_ERROR",
      );
    }

    const createRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: true,
        positions: [{ positionId: posCmId, isPrimary: true }],
        skillIds: [skillPassId],
      })
      .expect(201);

    const created = (createRes.body as SuccessEnvelope<PlayerProfileResponseDto>)
      .data;
    expect(created).toMatchObject({
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [
        {
          positionId: posCmId,
          name: "Central Midfielder",
          code: "CM",
          isPrimary: true,
        },
      ],
      skills: [{ skillId: skillPassId, name: "Passing" }],
      currentClub: null,
    });

    // Platform role remains USER
    expect(userRepository.getById(userAId)?.role).toBe(UserRole.USER);

    // Private User / UserProfile fields never leak
    const serialized = JSON.stringify(createRes.body);
    expect(serialized).not.toContain("playera-secret@example.com");
    expect(serialized).not.toContain("+919876543210");
    expect(serialized).not.toContain("2000-01-15");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain(userAId);

    // Duplicate creation rejected with 409 PLAYER_PROFILE_ALREADY_EXISTS
    const dupRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({})
      .expect(409);
    expect((dupRes.body as ErrorResponseBody).error.code).toBe(
      "PLAYER_PROFILE_ALREADY_EXISTS",
    );

    const getRes = await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(
      (getRes.body as SuccessEnvelope<PlayerProfileResponseDto>).data.id,
    ).toBe(created.id);

    const patchRes = await request(app.getHttpServer())
      .patch("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ experienceYears: 6, district: KeralaDistrict.Kozhikode })
      .expect(200);
    expect(
      (patchRes.body as SuccessEnvelope<PlayerProfileResponseDto>).data,
    ).toMatchObject({
      experienceYears: 6,
      district: KeralaDistrict.Kozhikode,
    });

    const visRes = await request(app.getHttpServer())
      .patch("/api/v1/players/profile/me/visibility")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ isDiscoverable: false })
      .expect(200);
    expect(
      (visRes.body as SuccessEnvelope<{ isDiscoverable: boolean }>).data,
    ).toEqual({ isDiscoverable: false });
  });

  it("manages Position & Skill catalogs, primary replacement, duplicates, invalid IDs, and owner isolation", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });
    const tokenB = await signTestAccessToken({
      sub: userB.id,
      email: userB.email,
      role: userB.role,
    });

    const posCatRes = await request(app.getHttpServer())
      .get("/api/v1/players/positions")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(
      (posCatRes.body as SuccessEnvelope<PositionCatalogResponseDto[]>).data,
    ).toHaveLength(2);

    const skillCatRes = await request(app.getHttpServer())
      .get("/api/v1/players/skills")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(
      (skillCatRes.body as SuccessEnvelope<SkillCatalogResponseDto[]>).data,
    ).toHaveLength(2);

    await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({})
      .expect(201);

    // Add first primary position for A
    await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/positions")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ positionId: posCmId, isPrimary: true })
      .expect(201);

    // Duplicate rejected with 409
    const dupPosRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/positions")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ positionId: posCmId, isPrimary: false })
      .expect(409);
    expect((dupPosRes.body as ErrorResponseBody).error.code).toBe(
      "DUPLICATE_PLAYER_POSITION",
    );

    // Invalid catalog position ID rejected with 404
    const missingPosRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/positions")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ positionId: "550e8400-e29b-41d4-a716-446655449999" })
      .expect(404);
    expect((missingPosRes.body as ErrorResponseBody).error.code).toBe(
      "POSITION_NOT_FOUND",
    );

    // Assigning second primary position unsets prior primary
    const swapRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/positions")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ positionId: posStId, isPrimary: true })
      .expect(201);
    const swappedList = (
      swapRes.body as SuccessEnvelope<PlayerPositionResponseDto[]>
    ).data;
    expect(swappedList.find((p) => p.positionId === posCmId)?.isPrimary).toBe(
      false,
    );
    expect(swappedList.find((p) => p.positionId === posStId)?.isPrimary).toBe(
      true,
    );

    // User B cannot delete User A's position
    await request(app.getHttpServer())
      .delete(`/api/v1/players/profile/me/positions/${posStId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .expect(404);

    // User A removes their own position
    const delPosRes = await request(app.getHttpServer())
      .delete(`/api/v1/players/profile/me/positions/${posStId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(
      (delPosRes.body as SuccessEnvelope<PlayerPositionResponseDto[]>).data.map(
        (p) => p.positionId,
      ),
    ).toEqual([posCmId]);

    // Skills: add, duplicate, missing, owner isolation, remove
    await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/skills")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ skillId: skillPassId })
      .expect(201);

    const dupSkillRes = await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/skills")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ skillId: skillPassId })
      .expect(409);
    expect((dupSkillRes.body as ErrorResponseBody).error.code).toBe(
      "DUPLICATE_PLAYER_SKILL",
    );

    await request(app.getHttpServer())
      .post("/api/v1/players/profile/me/skills")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ skillId: "550e8400-e29b-41d4-a716-446655449999" })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/players/profile/me/skills/${skillPassId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .expect(404);

    const delSkillRes = await request(app.getHttpServer())
      .delete(`/api/v1/players/profile/me/skills/${skillPassId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect(
      (delSkillRes.body as SuccessEnvelope<PlayerSkillResponseDto[]>).data,
    ).toEqual([]);
  });
});
