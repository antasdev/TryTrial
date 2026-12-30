import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import type {
  AcceptClubInvitationView,
  AcceptClubManagerTransferView,
  ApproveClubJoinRequestView,
  ClubActiveMemberView,
  ClubInvitationView,
  ClubJoinRequestQueueItemView,
  ClubJoinRequestView,
  ClubManagerTransferDetailView,
  ClubManagerTransferView,
  ClubMembershipHistoryItemView,
  ClubMembershipView,
  OwnActiveMembershipView,
  OwnClubJoinRequestView,
  OwnMembershipHistoryItemView,
  ReceivedClubInvitationView,
  SentClubInvitationView,
} from "../../src/application/dto/club-lifecycle.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { ClubInvitationStatus } from "../../src/domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../src/domain/enums/club-join-request-status.enum";
import { ClubManagerTransferStatus } from "../../src/domain/enums/club-manager-transfer-status.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { buildStoredUser } from "../factories/user.factory";
import type { InMemoryClubLifecycleStore } from "../fakes/in-memory-club-lifecycle.repositories";
import type { InMemoryClubRepository } from "../fakes/in-memory-club.repository";
import type { InMemoryManagerApplicationRepository } from "../fakes/in-memory-manager-application.repository";
import type { InMemoryPlayerProfileRepository } from "../fakes/in-memory-player-profile.repository";
import type { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ApiEnvelope<T> {
  success: true;
  data: T;
  pagination?: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

interface ErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

describe("Club Invitations, Join Requests, Memberships & Manager Transfers (e2e)", () => {
  const mgr1Id = "550e8400-e29b-41d4-a716-446655440000";
  const mgr2Id = "550e8400-e29b-41d4-a716-446655440001";
  const player1Id = "550e8400-e29b-41d4-a716-446655440002";
  const player2Id = "550e8400-e29b-41d4-a716-446655440003";
  const outsiderId = "550e8400-e29b-41d4-a716-446655440004";
  const suspendedUserId = "550e8400-e29b-41d4-a716-446655440005";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let userBlockRepository: InMemoryUserBlockRepository;
  let playerProfileRepository: InMemoryPlayerProfileRepository;
  let managerApplicationRepository: InMemoryManagerApplicationRepository;
  let clubRepository: InMemoryClubRepository;
  let clubLifecycleStore: InMemoryClubLifecycleStore;

  async function seedActiveUser(
    id: string,
    userName: string,
    displayName: string,
    status: AccountStatus = AccountStatus.ACTIVE,
  ): Promise<string> {
    userRepository.seed(
      buildStoredUser({
        id,
        email: `${userName}@example.com`,
        role: UserRole.USER,
        status,
        userName,
        displayName,
        profile: {
          profileImage: `public/avatars/${userName}.png`,
        },
      }),
    );
    return signTestAccessToken({
      sub: id,
      email: `${userName}@example.com`,
      role: UserRole.USER,
    });
  }

  async function seedClubForManager(
    managerId: string,
    clubName: string,
  ): Promise<string> {
    const applicationId = randomUUID();
    managerApplicationRepository.seedApplication({
      id: applicationId,
      userId: managerId,
      reason: null,
      proofDocumentUrl: `private/manager-proofs/${managerId}/proof.pdf`,
      proposedClubName: clubName,
      proposedDescription: `${clubName} description`,
      proposedLocation: "Kochi",
      proposedDistrict: KeralaDistrict.Ernakulam,
      proposedContactEmail: "club@example.com",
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
      userId: managerId,
      applicationId,
      name: clubName,
      description: `${clubName} description`,
      logoUrl: `public/clubs/${clubName.toLowerCase().replace(/\s+/g, "-")}.png`,
      coverImageUrl: null,
      location: "Kochi",
      district: KeralaDistrict.Ernakulam,
      contactEmail: "club@example.com",
      contactPhone: null,
    });
    return created.club.id;
  }

  beforeEach(async () => {
    const context = await createE2eApp();
    app = context.app;
    userRepository = context.userRepository;
    userBlockRepository = context.userBlockRepository;
    playerProfileRepository = context.playerProfileRepository;
    managerApplicationRepository = context.managerApplicationRepository;
    clubRepository = context.clubRepository;
    clubLifecycleStore = context.clubLifecycleStore;
  });

  afterEach(async () => {
    await app.close();
  });

  it("covers invitation lifecycle, security boundaries, cross-workflow conflicts, lazy expiry, and cross-club cancellation", async () => {
    const mgr1Token = await seedActiveUser(mgr1Id, "mgr_one", "Manager One");
    const mgr2Token = await seedActiveUser(mgr2Id, "mgr_two", "Manager Two");
    const p1Token = await seedActiveUser(player1Id, "player_one", "Player One");
    await seedActiveUser(player2Id, "player_two", "Player Two");
    const outsiderToken = await seedActiveUser(
      outsiderId,
      "outsider_u",
      "Outsider",
    );
    await seedActiveUser(
      suspendedUserId,
      "susp_u",
      "Suspended",
      AccountStatus.BLOCKED,
    );

    const club1Id = await seedClubForManager(mgr1Id, "Kochi United");
    const club2Id = await seedClubForManager(mgr2Id, "Calicut FC");

    // Unauthenticated guard & malformed UUID check
    await request(app.getHttpServer())
      .get("/api/v1/club-invitations/received")
      .expect(401);
    await request(app.getHttpServer())
      .post("/api/v1/clubs/not-a-uuid/invitations")
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "player_one" })
      .expect(400);

    // Unknown username -> 404 USER_NOT_FOUND
    const unknownRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "unknown_player_99" })
      .expect(404);
    expect((unknownRes.body as ErrorEnvelope).error.code).toBe("USER_NOT_FOUND");

    // Self-invite -> 400 VALIDATION_ERROR
    const selfRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "mgr_one" })
      .expect(400);
    expect((selfRes.body as ErrorEnvelope).error.code).toBe("VALIDATION_ERROR");

    // Non-manager -> 403 UNAUTHORIZED_CLUB_ACTION
    const nonMgrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .send({ username: "player_one" })
      .expect(403);
    expect((nonMgrRes.body as ErrorEnvelope).error.code).toBe(
      "UNAUTHORIZED_CLUB_ACTION",
    );

    // Suspended target -> uniform 404 USER_NOT_FOUND
    const suspRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "susp_u" })
      .expect(404);
    expect((suspRes.body as ErrorEnvelope).error.code).toBe("USER_NOT_FOUND");

    // Mutual block -> 403 USER_BLOCK_RESTRICTED
    await userBlockRepository.createBlock({
      blockerUserId: player1Id,
      blockedUserId: mgr1Id,
    });
    const blockRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "player_one" })
      .expect(403);
    expect((blockRes.body as ErrorEnvelope).error.code).toBe(
      "USER_BLOCK_RESTRICTED",
    );
    await userBlockRepository.deleteBlock({
      blockerUserId: player1Id,
      blockedUserId: mgr1Id,
    });

    // Target already in club -> 409 USER_ALREADY_IN_CLUB
    const alreadyInClubRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "mgr_two" })
      .expect(409);
    expect((alreadyInClubRes.body as ErrorEnvelope).error.code).toBe(
      "USER_ALREADY_IN_CLUB",
    );

    // Create invite in club 1 (also verifies username trim + case-insensitive normalization)
    const createRes1 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "  Player_One  " })
      .expect(201);
    const inv1 = (createRes1.body as ApiEnvelope<ClubInvitationView>).data;
    expect(inv1.status).toBe(ClubInvitationStatus.PENDING);

    // Duplicate pending invitation -> 409 DUPLICATE_PENDING_INVITATION
    const dupInvRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "player_one" })
      .expect(409);
    expect((dupInvRes.body as ErrorEnvelope).error.code).toBe(
      "DUPLICATE_PENDING_INVITATION",
    );

    // Join request while pending invite exists -> 409 DUPLICATE_PENDING_INVITATION
    const crossJoinRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(409);
    expect((crossJoinRes.body as ErrorEnvelope).error.code).toBe(
      "DUPLICATE_PENDING_INVITATION",
    );

    // Club 2 invites player1Id -> will be lazily expired
    const createRes2 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/invitations`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .send({ username: "player_one" })
      .expect(201);
    const inv2 = (createRes2.body as ApiEnvelope<ClubInvitationView>).data;

    // Also submit a join request to Club 2 from outsider, wait no — let player1Id submit join req? Club 2 already invited player1Id, so let's decline inv2 after testing expiry or create another club!
    // Expire inv2 directly in store and check lazy expiry on accept & PENDING exclusion on list
    const storedInv2 = clubLifecycleStore.invitations.get(inv2.id)!;
    clubLifecycleStore.invitations.set(inv2.id, {
      ...storedInv2,
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    const expAcceptRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${inv2.id}/accept`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(409);
    expect((expAcceptRes.body as ErrorEnvelope).error.code).toBe(
      "INVITATION_EXPIRED",
    );
    expect(clubLifecycleStore.invitations.get(inv2.id)?.status).toBe(
      ClubInvitationStatus.EXPIRED,
    );

    // PENDING filter excludes expired inv2
    const receivedPending = await request(app.getHttpServer())
      .get("/api/v1/club-invitations/received?status=PENDING")
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    const receivedItems = (
      receivedPending.body as ApiEnvelope<ReceivedClubInvitationView[]>
    ).data;
    expect(receivedItems).toHaveLength(1);
    expect(receivedItems[0]?.id).toBe(inv1.id);
    expect(receivedItems[0]?.club.name).toBe("Kochi United");

    // Cancelling an already-persisted EXPIRED invitation returns 409 INVITATION_EXPIRED
    const cancelAlreadyExpiredRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${inv2.id}/cancel`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .expect(409);
    expect((cancelAlreadyExpiredRes.body as ErrorEnvelope).error.code).toBe(
      "INVITATION_EXPIRED",
    );

    // Cancelling a PENDING invitation whose expiresAt has passed discovers expiry & returns 409 INVITATION_EXPIRED
    const invExpOnCancel = (
      (
        await request(app.getHttpServer())
          .post(`/api/v1/clubs/${club2Id}/invitations`)
          .set("Authorization", `Bearer ${mgr2Token}`)
          .send({ username: "player_two" })
          .expect(201)
      ).body as ApiEnvelope<ClubInvitationView>
    ).data;
    clubLifecycleStore.invitations.set(invExpOnCancel.id, {
      ...clubLifecycleStore.invitations.get(invExpOnCancel.id)!,
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });
    const cancelExpiredRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${invExpOnCancel.id}/cancel`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .expect(409);
    expect((cancelExpiredRes.body as ErrorEnvelope).error.code).toBe(
      "INVITATION_EXPIRED",
    );
    expect(
      clubLifecycleStore.invitations.get(invExpOnCancel.id)?.status,
    ).toBe(ClubInvitationStatus.EXPIRED);

    // Non-manager viewing sent invitations receives standardized 403 UNAUTHORIZED_CLUB_ACTION
    const unauthSentRes = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(403);
    expect((unauthSentRes.body as ErrorEnvelope).error.code).toBe(
      "UNAUTHORIZED_CLUB_ACTION",
    );

    // Sent invitations list by manager
    const sentList = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(200);
    expect(
      (sentList.body as ApiEnvelope<SentClubInvitationView[]>).data[0]
        ?.invitedUser.userName,
    ).toBe("player_one");

    // Outsider cannot decline or accept inv1
    await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${inv1.id}/decline`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(403);

    // Re-invite player1Id from Club 2 (allowed since previous expired), submit join request from outsider, test decline & cancel
    const createRes2Fresh = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/invitations`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .send({ username: "player_one" })
      .expect(201);
    const inv2FreshId = (
      createRes2Fresh.body as ApiEnvelope<ClubInvitationView>
    ).data.id;

    const createResOutsider = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/invitations`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .send({ username: "outsider_u" })
      .expect(201);
    const invOutsiderId = (
      createResOutsider.body as ApiEnvelope<ClubInvitationView>
    ).data.id;

    // Manager cancels outsider invitation
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${invOutsiderId}/cancel`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .expect(200);
    expect((cancelRes.body as ApiEnvelope<ClubInvitationView>).data.status).toBe(
      ClubInvitationStatus.CANCELLED,
    );

    // Player1 accepts inv1 -> Club 1 active membership + cancels Club 2 pending invite
    const acceptRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${inv1.id}/accept`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    const acceptData = (
      acceptRes.body as ApiEnvelope<AcceptClubInvitationView>
    ).data;
    expect(acceptData.invitation.status).toBe(ClubInvitationStatus.ACCEPTED);
    expect(acceptData.membership.role).toBe(ClubMembershipRole.PLAYER);
    expect(clubLifecycleStore.invitations.get(inv2FreshId)?.status).toBe(
      ClubInvitationStatus.CANCELLED,
    );

    // Decline on new invitation for outsider
    const invDeclineTarget = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/invitations`)
      .set("Authorization", `Bearer ${mgr2Token}`)
      .send({ username: "outsider_u" })
      .expect(201);
    const invDeclineId = (
      invDeclineTarget.body as ApiEnvelope<ClubInvitationView>
    ).data.id;

    const declineRes = await request(app.getHttpServer())
      .post(`/api/v1/club-invitations/${invDeclineId}/decline`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(200);
    expect(
      (declineRes.body as ApiEnvelope<ClubInvitationView>).data.status,
    ).toBe(ClubInvitationStatus.DECLINED);
  });

  it("covers join requests lifecycle: submit, cancel without cooldown, reject with 7-day cooldown, approve, and REMOVED block", async () => {
    const mgr1Token = await seedActiveUser(mgr1Id, "jr_mgr", "JR Manager");
    const p1Token = await seedActiveUser(player1Id, "jr_p1", "JR Player1");
    const p2Token = await seedActiveUser(player2Id, "jr_p2", "JR Player2");

    const club1Id = await seedClubForManager(mgr1Id, "Thrissur Bulls");

    // Submit & cancel -> no cooldown -> immediate resubmit allowed
    const sub1 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(201);
    const req1Id = (sub1.body as ApiEnvelope<ClubJoinRequestView>).data.id;

    const cancel1 = await request(app.getHttpServer())
      .post(`/api/v1/club-join-requests/${req1Id}/cancel`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect((cancel1.body as ApiEnvelope<ClubJoinRequestView>).data.status).toBe(
      ClubJoinRequestStatus.CANCELLED,
    );

    const sub2 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(201);
    const req2Id = (sub2.body as ApiEnvelope<ClubJoinRequestView>).data.id;

    // Duplicate pending join request -> 409 DUPLICATE_PENDING_JOIN_REQUEST
    const dupJoin = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(409);
    expect((dupJoin.body as ErrorEnvelope).error.code).toBe(
      "DUPLICATE_PENDING_JOIN_REQUEST",
    );

    // Cross-workflow invite when pending join request exists -> 409 DUPLICATE_PENDING_JOIN_REQUEST
    const crossInv = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "jr_p1" })
      .expect(409);
    expect((crossInv.body as ErrorEnvelope).error.code).toBe(
      "DUPLICATE_PENDING_JOIN_REQUEST",
    );

    // List club queue (default status=PENDING) and own requests
    const queueRes = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(200);
    const queueItems = (
      queueRes.body as ApiEnvelope<ClubJoinRequestQueueItemView[]>
    ).data;
    expect(queueItems).toHaveLength(1);
    expect(queueItems[0]?.applicant.userName).toBe("jr_p1");

    const ownRes = await request(app.getHttpServer())
      .get("/api/v1/club-join-requests/me")
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(
      (ownRes.body as ApiEnvelope<OwnClubJoinRequestView[]>).data.length,
    ).toBeGreaterThanOrEqual(2);

    // Manager rejects req2 -> 7-day cooldown enforced
    const rejRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests/${req2Id}/reject`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(200);
    expect(
      (rejRes.body as ApiEnvelope<ClubJoinRequestView>).data
        .eligibleToRequestAt,
    ).not.toBeNull();

    const cooldownRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(409);
    expect((cooldownRes.body as ErrorEnvelope).error.code).toBe(
      "JOIN_REQUEST_COOLDOWN",
    );

    // Player2 submits -> approved -> removed -> cannot submit join request (`403 REMOVED_PLAYER_MUST_BE_INVITED`)
    const subP2 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p2Token}`)
      .expect(201);
    const p2ReqId = (subP2.body as ApiEnvelope<ClubJoinRequestView>).data.id;

    const appP2 = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests/${p2ReqId}/approve`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(200);
    expect(
      (appP2.body as ApiEnvelope<ApproveClubJoinRequestView>).data.membership
        .status,
    ).toBe(ClubMembershipStatus.ACTIVE);

    await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/members/${player2Id}/remove`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ removalReason: "Squad size cut" })
      .expect(200);

    const blockedJoinAfterRemove = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/join-requests`)
      .set("Authorization", `Bearer ${p2Token}`)
      .expect(403);
    expect((blockedJoinAfterRemove.body as ErrorEnvelope).error.code).toBe(
      "REMOVED_PLAYER_MUST_BE_INVITED",
    );
  });

  it("covers membership queries, leave/remove guards, non-leakage, and complete manager transfer + departure cleanup", async () => {
    const mgr1Token = await seedActiveUser(mgr1Id, "tr_mgr", "TR Manager");
    const p1Token = await seedActiveUser(player1Id, "tr_p1", "TR Player1");
    const p2Token = await seedActiveUser(player2Id, "tr_p2", "TR Player2");
    const outsiderToken = await seedActiveUser(
      outsiderId,
      "tr_out",
      "TR Outsider",
    );

    const pos = playerProfileRepository.seedPosition({
      id: "440e8400-e29b-41d4-a716-446655440001",
      name: "Central Midfielder",
      code: "CM",
    });
    await playerProfileRepository.createProfile({
      userId: player1Id,
      experienceYears: 3,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: [{ positionId: pos.id, isPrimary: true }],
      skillIds: [],
    });

    const clubId = await seedClubForManager(mgr1Id, "Malabar Mariners");

    // Initially no active membership for outsider
    const ownEmpty = await request(app.getHttpServer())
      .get("/api/v1/club-memberships/me")
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect((ownEmpty.body as ApiEnvelope<OwnActiveMembershipView | null>).data).toBeNull();

    // Add player1 and player2 via invite + accept
    for (const [uname, token] of [
      ["tr_p1", p1Token],
      ["tr_p2", p2Token],
    ] as const) {
      const inv = await request(app.getHttpServer())
        .post(`/api/v1/clubs/${clubId}/invitations`)
        .set("Authorization", `Bearer ${mgr1Token}`)
        .send({ username: uname })
        .expect(201);
      await request(app.getHttpServer())
        .post(
          `/api/v1/club-invitations/${(inv.body as ApiEnvelope<ClubInvitationView>).data.id}/accept`,
        )
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
    }

    // Active members list (role filter + public fields + positions, no email/password leakage)
    const membersRes = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/members?role=PLAYER`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(200);
    const members = (membersRes.body as ApiEnvelope<ClubActiveMemberView[]>)
      .data;
    expect(members).toHaveLength(2);
    const p1Member = members.find((m) => m.userId === player1Id)!;
    expect(p1Member.positions[0]?.code).toBe("CM");
    expect(JSON.stringify(membersRes.body)).not.toContain("tr_p1@example.com");

    // Own active membership
    const ownActiveRes = await request(app.getHttpServer())
      .get("/api/v1/club-memberships/me")
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    const ownActive = (
      ownActiveRes.body as ApiEnvelope<OwnActiveMembershipView>
    ).data;
    expect(ownActive.club.id).toBe(clubId);
    expect(ownActive.membership.role).toBe(ClubMembershipRole.PLAYER);

    // Manager leave & self-remove -> 422
    const mgrLeaveRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/leave`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(422);
    expect((mgrLeaveRes.body as ErrorEnvelope).error.code).toBe(
      "MANAGER_CANNOT_LEAVE_CLUB",
    );

    const selfRemoveRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/members/${mgr1Id}/remove`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({})
      .expect(422);
    expect((selfRemoveRes.body as ErrorEnvelope).error.code).toBe(
      "CANNOT_REMOVE_SELF_AS_MANAGER",
    );

    // Initiate transfer to player1Id
    const initRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ newManagerId: player1Id })
      .expect(201);
    const transfer1 = (initRes.body as ApiEnvelope<ClubManagerTransferView>)
      .data;

    // Duplicate pending transfer -> 409 PENDING_TRANSFER_EXISTS
    const dupTrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ newManagerId: player2Id })
      .expect(409);
    expect((dupTrRes.body as ErrorEnvelope).error.code).toBe(
      "PENDING_TRANSFER_EXISTS",
    );

    // Unrelated player2 leaves -> transfer1 stays PENDING
    const p2LeaveRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/leave`)
      .set("Authorization", `Bearer ${p2Token}`)
      .expect(200);
    expect(
      (p2LeaveRes.body as ApiEnvelope<ClubMembershipView>).data.status,
    ).toBe(ClubMembershipStatus.LEFT);

    const currentStillPending = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/manager-transfers/current`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(
      (currentStillPending.body as ApiEnvelope<ClubManagerTransferDetailView>)
        .data.id,
    ).toBe(transfer1.id);

    // Proposed player1 leaves -> transfer1 automatically cancelled!
    await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/leave`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(clubLifecycleStore.transfers.get(transfer1.id)?.status).toBe(
      ClubManagerTransferStatus.CANCELLED,
    );

    // Re-invite player1 & accept -> test reject, cancel, expiry, and successful accept
    const invBack = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/invitations`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .send({ username: "tr_p1" })
      .expect(201);
    await request(app.getHttpServer())
      .post(
        `/api/v1/club-invitations/${(invBack.body as ApiEnvelope<ClubInvitationView>).data.id}/accept`,
      )
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);

    // Initiate & reject
    const trRej = (
      (
        await request(app.getHttpServer())
          .post(`/api/v1/clubs/${clubId}/manager-transfers`)
          .set("Authorization", `Bearer ${mgr1Token}`)
          .send({ newManagerId: player1Id })
          .expect(201)
      ).body as ApiEnvelope<ClubManagerTransferView>
    ).data;

    const rejTrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers/${trRej.id}/reject`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(
      (rejTrRes.body as ApiEnvelope<ClubManagerTransferView>).data.status,
    ).toBe(ClubManagerTransferStatus.REJECTED);

    // Initiate & expire -> 409 TRANSFER_EXPIRED
    const trExp = (
      (
        await request(app.getHttpServer())
          .post(`/api/v1/clubs/${clubId}/manager-transfers`)
          .set("Authorization", `Bearer ${mgr1Token}`)
          .send({ newManagerId: player1Id })
          .expect(201)
      ).body as ApiEnvelope<ClubManagerTransferView>
    ).data;
    clubLifecycleStore.transfers.set(trExp.id, {
      ...clubLifecycleStore.transfers.get(trExp.id)!,
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });
    const expTrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers/${trExp.id}/accept`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(409);
    expect((expTrRes.body as ErrorEnvelope).error.code).toBe(
      "TRANSFER_EXPIRED",
    );

    // Initiate & manager cancels
    const trCan = (
      (
        await request(app.getHttpServer())
          .post(`/api/v1/clubs/${clubId}/manager-transfers`)
          .set("Authorization", `Bearer ${mgr1Token}`)
          .send({ newManagerId: player1Id })
          .expect(201)
      ).body as ApiEnvelope<ClubManagerTransferView>
    ).data;
    const canTrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers/${trCan.id}/cancel`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(200);
    expect(
      (canTrRes.body as ApiEnvelope<ClubManagerTransferView>).data.status,
    ).toBe(ClubManagerTransferStatus.CANCELLED);

    // Initiate & accept -> role swap completes
    const trOk = (
      (
        await request(app.getHttpServer())
          .post(`/api/v1/clubs/${clubId}/manager-transfers`)
          .set("Authorization", `Bearer ${mgr1Token}`)
          .send({ newManagerId: player1Id })
          .expect(201)
      ).body as ApiEnvelope<ClubManagerTransferView>
    ).data;

    // Outsider cannot view current transfer
    await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/manager-transfers/current`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(403);

    const accTrRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${clubId}/manager-transfers/${trOk.id}/accept`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    const accData = (
      accTrRes.body as ApiEnvelope<AcceptClubManagerTransferView>
    ).data;
    expect(accData.transfer.status).toBe(ClubManagerTransferStatus.ACCEPTED);
    expect(accData.newManagerMembership.role).toBe(ClubMembershipRole.MANAGER);
    expect(accData.previousManagerMembership.role).toBe(
      ClubMembershipRole.PLAYER,
    );

    // New active manager can view current transfer; former currentManagerId is now rejected with 403
    await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/manager-transfers/current`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/manager-transfers/current`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(403);

    // New manager can view club membership history; old manager gets 403
    await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/members/history?status=LEFT`)
      .set("Authorization", `Bearer ${mgr1Token}`)
      .expect(403);

    const clubHistoryRes = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${clubId}/members/history?status=LEFT`)
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(
      (clubHistoryRes.body as ApiEnvelope<ClubMembershipHistoryItemView[]>)
        .data.length,
    ).toBe(2);

    const ownHistoryRes = await request(app.getHttpServer())
      .get("/api/v1/club-memberships/me/history")
      .set("Authorization", `Bearer ${p1Token}`)
      .expect(200);
    expect(
      (ownHistoryRes.body as ApiEnvelope<OwnMembershipHistoryItemView[]>).data
        .length,
    ).toBe(2);
  });
});
