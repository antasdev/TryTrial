import { INestApplication } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { App } from "supertest/types";
import type { ClubInvitationView } from "../../src/application/dto/club-lifecycle.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type {
  PlayerDiscoveryItemResponseDto,
  PlayerProfileResponseDto,
  PublicPlayerProfileResponseDto,
} from "../../src/presentation/http/dto/player-profile-dtos";
import type { CurrentUserResponseDto } from "../../src/presentation/http/mappers/user-response.mapper";
import {
  buildStoredUser,
  DEFAULT_TEST_PASSWORD,
  hashTestPassword,
} from "../factories/user.factory";
import type { InMemoryClubRepository } from "../fakes/in-memory-club.repository";
import type { InMemoryManagerApplicationRepository } from "../fakes/in-memory-manager-application.repository";
import type { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

interface ErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

describe("Phase 3F Existing Module Integration (e2e)", () => {
  const mgrId = "550e8400-e29b-41d4-a716-446655440010";
  const playerId = "550e8400-e29b-41d4-a716-446655440011";
  const outsiderId = "550e8400-e29b-41d4-a716-446655440012";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let userBlockRepository: InMemoryUserBlockRepository;
  let managerApplicationRepository: InMemoryManagerApplicationRepository;
  let clubRepository: InMemoryClubRepository;

  async function seedUser(
    id: string,
    userName: string,
    displayName: string,
    status: AccountStatus = AccountStatus.ACTIVE,
  ): Promise<string> {
    const passwordHash = await hashTestPassword(DEFAULT_TEST_PASSWORD);
    userRepository.seed(
      buildStoredUser({
        id,
        email: `${userName}@example.com`,
        passwordHash,
        role: UserRole.USER,
        status,
        userName,
        displayName,
      }),
    );
    return signTestAccessToken({
      sub: id,
      email: `${userName}@example.com`,
      role: UserRole.USER,
    });
  }

  async function seedClub(ownerId: string, name: string): Promise<string> {
    const applicationId = randomUUID();
    managerApplicationRepository.seedApplication({
      id: applicationId,
      userId: ownerId,
      reason: null,
      proofDocumentUrl: `private/manager-proofs/${ownerId}/proof.pdf`,
      proposedClubName: name,
      proposedDescription: "E2E Club",
      proposedLocation: "Kochi",
      proposedDistrict: KeralaDistrict.Ernakulam,
      proposedContactEmail: null,
      proposedContactPhone: null,
      proposedLogoUrl: null,
      proposedCoverImageUrl: null,
      status: ManagerApplicationStatus.APPROVED,
      reviewedBy: "990e8400-e29b-41d4-a716-446655440099",
      reviewedAt: new Date("2026-12-10T08:00:00.000Z"),
      rejectionReason: null,
      clubId: null,
      createdAt: new Date("2026-12-10T07:00:00.000Z"),
      updatedAt: new Date("2026-12-10T08:00:00.000Z"),
    });
    const created = await clubRepository.createClubAtomic({
      userId: ownerId,
      applicationId,
      name,
      description: "E2E Club",
      logoUrl: null,
      coverImageUrl: null,
      location: "Kochi",
      district: KeralaDistrict.Ernakulam,
      contactEmail: null,
      contactPhone: null,
    });
    return created.club.id;
  }

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    userBlockRepository = ctx.userBlockRepository;
    managerApplicationRepository = ctx.managerApplicationRepository;
    clubRepository = ctx.clubRepository;
  });

  afterEach(async () => {
    await app.close();
  });

  it("integrates auth (/login, /me), player profiles, discovery (clubId & currentClub), and sole-manager lifecycle protection", async () => {
    const mgrToken = await seedUser(mgrId, "int_mgr", "Int Manager");
    const playerToken = await seedUser(playerId, "int_plr", "Int Player");
    const outsiderToken = await seedUser(outsiderId, "int_out", "Int Outsider");
    const clubId = await seedClub(mgrId, "Ernakulam Royals");

    // Create hidden player profile for playerId
    await request(app.getHttpServer())
      .post("/api/v1/players/profile")
      .set("Authorization", `Bearer ${playerToken}`)
      .send({
        experienceYears: 5,
        district: KeralaDistrict.Ernakulam,
        isDiscoverable: false,
      })
      .expect(201);

    // Join club via invitation
    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/invitations`)
      .set("Authorization", `Bearer ${mgrToken}`)
      .send({ username: "int_plr" })
      .expect(201);
    const invId = (invRes.body as ApiEnvelope<ClubInvitationView>).data.id;
    await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${invId}/accept`)
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);

    // /auth/login & /auth/me reflect hasPlayerProfile + activeClubMembership
    const loginRes = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .send({
        email: "int_plr@example.com",
        password: DEFAULT_TEST_PASSWORD,
      })
      .expect(200);
    const loginBody = loginRes.body as ApiEnvelope<{
      user: {
        hasPlayerProfile: boolean;
        activeClubMembership: {
          clubId: string;
          clubName: string;
          role: ClubMembershipRole;
        } | null;
      };
    }>;
    expect(loginBody.data.user.hasPlayerProfile).toBe(true);
    expect(loginBody.data.user.activeClubMembership).toMatchObject({
      clubId,
      clubName: "Ernakulam Royals",
      role: ClubMembershipRole.PLAYER,
    });

    const meRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);
    const meData = (meRes.body as ApiEnvelope<CurrentUserResponseDto>).data;
    expect(meData.hasPlayerProfile).toBe(true);
    expect(meData.activeClubMembership?.clubId).toBe(clubId);

    // Own player profile reflects currentClub
    const ownProfileRes = await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);
    expect(
      (ownProfileRes.body as ApiEnvelope<PlayerProfileResponseDto>).data
        .currentClub,
    ).toMatchObject({
      clubId,
      clubName: "Ernakulam Royals",
      role: ClubMembershipRole.PLAYER,
    });

    // Hidden profile accessible to same-club teammate (mgr), 404 to outsider
    const teammateProfile = await request(app.getHttpServer())
      .get(`/api/v1/players/${playerId}/profile`)
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(200);
    expect(
      (teammateProfile.body as ApiEnvelope<PublicPlayerProfileResponseDto>).data
        .currentClub?.clubId,
    ).toBe(clubId);

    await request(app.getHttpServer())
      .get(`/api/v1/players/${playerId}/profile`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(404);

    // Make player discoverable & test ?clubId= filter
    await request(app.getHttpServer())
      .patch("/api/v1/players/profile/me/visibility")
      .set("Authorization", `Bearer ${playerToken}`)
      .send({ isDiscoverable: true })
      .expect(200);

    const discoverRes = await request(app.getHttpServer())
      .get(`/api/v1/players/discover?clubId=${clubId}`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(200);
    const discovered = (
      discoverRes.body as ApiEnvelope<PlayerDiscoveryItemResponseDto[]>
    ).data;
    expect(discovered).toHaveLength(1);
    expect(discovered[0]?.userId).toBe(playerId);
    expect(discovered[0]?.currentClub?.clubId).toBe(clubId);

    // UserBlock excludes from discovery
    await userBlockRepository.createBlock({
      blockerUserId: playerId,
      blockedUserId: outsiderId,
    });
    const blockedDiscoverRes = await request(app.getHttpServer())
      .get(`/api/v1/players/discover?clubId=${clubId}`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(200);
    expect(
      (
        blockedDiscoverRes.body as ApiEnvelope<
          PlayerDiscoveryItemResponseDto[]
        >
      ).data,
    ).toHaveLength(0);

    // Sole manager blocked from deactivation & erasure request (422 SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE)
    const deactBlocked = await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(422);
    expect((deactBlocked.body as ErrorEnvelope).error.code).toBe(
      "SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE",
    );

    const eraseBlocked = await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(422);
    expect((eraseBlocked.body as ErrorEnvelope).error.code).toBe(
      "SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE",
    );

    // Player leaves club -> currentClub & activeClubMembership become null
    await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/leave`)
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);

    const afterLeaveMe = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);
    expect(
      (afterLeaveMe.body as ApiEnvelope<CurrentUserResponseDto>).data
        .activeClubMembership,
    ).toBeNull();

    const afterLeaveProfile = await request(app.getHttpServer())
      .get("/api/v1/players/profile/me")
      .set("Authorization", `Bearer ${playerToken}`)
      .expect(200);
    expect(
      (afterLeaveProfile.body as ApiEnvelope<PlayerProfileResponseDto>).data
        .currentClub,
    ).toBeNull();

    // Manager deactivates club -> manager can now deactivate account (200) & cannot call club endpoints
    await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/deactivate`)
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post("/api/v1/users/me/deactivate")
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get("/api/v1/club-memberships/me")
      .set("Authorization", `Bearer ${mgrToken}`)
      .expect(401);
  });
});
