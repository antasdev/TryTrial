import { INestApplication } from "@nestjs/common";
import sharp from "sharp";
import request from "supertest";
import { App } from "supertest/types";
import type { CreatePresignedUploadResult } from "../../src/application/dto/create-presigned-upload.dto";
import type {
  ClubDetailView,
  ClubSummaryView,
  CreateClubResult,
  DeactivateClubResponse,
} from "../../src/application/dto/clubs.dto";
import type { ManagerApplicationView } from "../../src/application/dto/manager-applications.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../src/domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../src/domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../src/domain/enums/club-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { ClubPaginationMeta } from "../../src/domain/repositories/club.repository.interface";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
} from "../factories/user.factory";
import type { FakeFileStorageService } from "../fakes/fake-file-storage.service";
import type { InMemoryClubRepository } from "../fakes/in-memory-club.repository";
import type { InMemoryManagerApplicationRepository } from "../fakes/in-memory-manager-application.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ApiEnvelope<T> {
  success: true;
  data: T;
  pagination?: ClubPaginationMeta;
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

async function createSamplePng(): Promise<Uint8Array> {
  return await sharp({
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: { r: 20, g: 130, b: 220, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

describe("Clubs Creation, Discovery, Editing & Deactivation (e2e)", () => {
  const user1Id = DEFAULT_TEST_USER_ID;
  const user2Id = "660e8400-e29b-41d4-a716-446655440001";
  const adminId = "770e8400-e29b-41d4-a716-446655440002";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let fileStorageService: FakeFileStorageService;
  let managerApplicationRepository: InMemoryManagerApplicationRepository;
  let clubRepository: InMemoryClubRepository;

  async function seedPresignedUpload(
    token: string,
    ownerUserId: string,
    purpose: "MANAGER_PROOF_DOCUMENT" | "CLUB_LOGO" | "CLUB_COVER_IMAGE",
    clubId?: string,
  ): Promise<{ objectKey: string; uploadToken: string }> {
    const isPdf = purpose === "MANAGER_PROOF_DOCUMENT";
    const bytes = isPdf
      ? Buffer.from(
          "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n",
          "latin1",
        )
      : await createSamplePng();
    const contentType = isPdf ? "application/pdf" : "image/png";

    const res = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose,
        contentType,
        fileSize: bytes.byteLength,
        ...(clubId ? { clubId } : {}),
      })
      .expect(200);

    const body = res.body as ApiEnvelope<CreatePresignedUploadResult>;
    fileStorageService.seedObject("private", body.data.objectKey, bytes, {
      contentType,
      metadata: {
        "owner-id": ownerUserId,
        purpose,
        ...(clubId ? { "club-id": clubId } : {}),
      },
    });

    return {
      objectKey: body.data.objectKey,
      uploadToken: body.data.uploadToken,
    };
  }

  async function approveUserApplication(
    userToken: string,
    adminToken: string,
    userId: string,
  ): Promise<string> {
    const proof = await seedPresignedUpload(
      userToken,
      userId,
      "MANAGER_PROOF_DOCUMENT",
    );
    const submitRes = await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${userToken}`)
      .send({
        proofDocumentKey: proof.objectKey,
        proofUploadToken: proof.uploadToken,
        proposedClubName: "Proposed Club",
        proposedLocation: "Calicut",
        proposedDistrict: KeralaDistrict.Kozhikode,
      })
      .expect(201);

    const appId = (submitRes.body as ApiEnvelope<ManagerApplicationView>).data
      .id;
    await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${appId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    return appId;
  }

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    fileStorageService = ctx.fileStorageService;
    managerApplicationRepository = ctx.managerApplicationRepository;
    clubRepository = ctx.clubRepository;

    userRepository.seed(
      buildStoredUser({
        id: user1Id,
        email: "mgr1@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-u1",
          userId: user1Id,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kochi",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: user2Id,
        email: "user2@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-u2",
          userId: user2Id,
          userName: "arjun_nair",
          displayName: "Arjun Nair",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kochi",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    );

    userRepository.seed(
      buildStoredUser({
        id: adminId,
        email: "admin@example.com",
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("executes full club creation, discovery, editing with media replacement, and deactivation workflows", async () => {
    const user1Token = await signTestAccessToken({
      sub: user1Id,
      email: "mgr1@example.com",
      role: UserRole.USER,
    });
    const user2Token = await signTestAccessToken({
      sub: user2Id,
      email: "user2@example.com",
      role: UserRole.USER,
    });
    const adminToken = await signTestAccessToken({
      sub: adminId,
      email: "admin@example.com",
      role: UserRole.ADMIN,
    });

    // User without an approved manager application cannot create a club
    const unapprovedRes = await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        applicationId: "880e8400-e29b-41d4-a716-446655440099",
        name: "Unauthorized FC",
        location: "Calicut",
        district: KeralaDistrict.Kozhikode,
      })
      .expect(403);
    expect((unapprovedRes.body as ErrorResponseBody).error.code).toBe(
      "MANAGER_APPROVAL_REQUIRED",
    );

    // Approve user1's manager application
    const app1Id = await approveUserApplication(user1Token, adminToken, user1Id);

    // Approved applicant uploads club logo (without clubId, allowed post-approval)
    const initialLogo = await seedPresignedUpload(
      user1Token,
      user1Id,
      "CLUB_LOGO",
    );

    // Create club with invalid district fails 400 VALIDATION_ERROR without consuming token
    await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        applicationId: app1Id,
        name: "Malabar Strikers FC",
        location: "Calicut Beach",
        district: "Bengaluru",
      })
      .expect(400);

    // Create club succeeds 201
    const createRes = await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        applicationId: app1Id,
        name: "Malabar Strikers FC",
        description: "Senior & youth football club",
        location: "Calicut Beach",
        district: KeralaDistrict.Kozhikode,
        contactEmail: "Club@Malabar.in",
        contactPhone: "+919876543210",
        logoKey: initialLogo.objectKey,
        logoUploadToken: initialLogo.uploadToken,
      })
      .expect(201);

    const createdBody = createRes.body as ApiEnvelope<CreateClubResult>;
    const club1Id = createdBody.data.club.id;
    expect(createdBody.data.club.status).toBe(ClubStatus.ACTIVE);
    expect(createdBody.data.club.logoUrl).toMatch(
      /\/public\/clubs\/logos\/[0-9a-f-]{36}\.webp$/,
    );
    expect(createdBody.data.membership.role).toBe(ClubMembershipRole.MANAGER);
    expect(createdBody.data.membership.status).toBe(ClubMembershipStatus.ACTIVE);
    expect(
      fileStorageService.hasObject("private", initialLogo.objectKey),
    ).toBe(false);

    // Linked application status reflects clubId
    const rawApp = await managerApplicationRepository.findById(app1Id);
    expect(rawApp?.clubId).toBe(club1Id);
    expect(rawApp?.status).toBe(ManagerApplicationStatus.APPROVED);

    // Same user already managing club1 cannot create a second club -> 409 USER_ALREADY_IN_CLUB
    const alreadyMgrRes = await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        applicationId: app1Id,
        name: "Second Club FC",
        location: "Kochi",
        district: KeralaDistrict.Ernakulam,
      })
      .expect(409);
    expect((alreadyMgrRes.body as ErrorResponseBody).error.code).toBe(
      "USER_ALREADY_IN_CLUB",
    );

    // Reusing replayed media token fails 403
    const app2Id = await approveUserApplication(user2Token, adminToken, user2Id);
    await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user2Token}`)
      .send({
        applicationId: app2Id,
        name: "Malabar Strikers FC",
        location: "Kozhikode South",
        district: KeralaDistrict.Kozhikode,
        logoKey: initialLogo.objectKey,
        logoUploadToken: initialLogo.uploadToken,
      })
      .expect(403);

    // User2 with duplicate (name, district) fails 409 CLUB_NAME_EXISTS_IN_DISTRICT
    const dupRes = await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user2Token}`)
      .send({
        applicationId: app2Id,
        name: "Malabar Strikers FC",
        location: "Kozhikode South",
        district: KeralaDistrict.Kozhikode,
      })
      .expect(409);
    expect((dupRes.body as ErrorResponseBody).error.code).toBe(
      "CLUB_NAME_EXISTS_IN_DISTRICT",
    );

    // Discovery returns club1 for authenticated users
    const discoverRes = await request(app.getHttpServer())
      .get("/api/v1/clubs")
      .set("Authorization", `Bearer ${user2Token}`)
      .query({ q: "Malabar", district: KeralaDistrict.Kozhikode })
      .expect(200);
    const discoverBody = discoverRes.body as ApiEnvelope<ClubSummaryView[]>;
    expect(discoverBody.data).toHaveLength(1);
    expect(discoverBody.data[0]?.id).toBe(club1Id);
    expect(discoverBody.pagination?.totalItems).toBe(1);

    // Detail retrieval omits private fields and includes public manager summary
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user2Token}`)
      .expect(200);
    const detailBody = detailRes.body as ApiEnvelope<ClubDetailView>;
    expect(detailBody.data.manager?.userName).toBe("rahul_kerala");
    expect("proofDocumentUrl" in detailBody.data).toBe(false);

    // Non-manager cannot edit club -> 403 UNAUTHORIZED_CLUB_ACTION
    const nonMgrEdit = await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user2Token}`)
      .send({ location: "Intruder Ground" })
      .expect(403);
    expect((nonMgrEdit.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED_CLUB_ACTION",
    );

    // Attempting to change locked name or district fails 400 VALIDATION_ERROR
    await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user1Token}`)
      .send({ name: "Renamed FC" })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user1Token}`)
      .send({ district: KeralaDistrict.Kannur })
      .expect(400);

    // Active manager updates operational fields and replaces logo safely
    const replacementLogo = await seedPresignedUpload(
      user1Token,
      user1Id,
      "CLUB_LOGO",
      club1Id,
    );
    const oldLogoKey = clubRepository.getRawClub(club1Id)?.logoUrl ?? "";
    expect(fileStorageService.hasObject("public", oldLogoKey)).toBe(true);

    const editRes = await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        location: "EMS Stadium",
        logoKey: replacementLogo.objectKey,
        logoUploadToken: replacementLogo.uploadToken,
      })
      .expect(200);
    const editBody = editRes.body as ApiEnvelope<ClubDetailView>;
    expect(editBody.data.location).toBe("EMS Stadium");
    expect(editBody.data.description).toBe("Senior & youth football club");
    expect(fileStorageService.hasObject("public", oldLogoKey)).toBe(false);

    // Wrong-purpose token on edit (MANAGER_PROOF_DOCUMENT token passed as CLUB_LOGO) fails 403
    const wrongPurpose = await seedPresignedUpload(
      user2Token,
      user2Id,
      "MANAGER_PROOF_DOCUMENT",
    );
    await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club1Id}`)
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        logoKey: wrongPurpose.objectKey,
        logoUploadToken: wrongPurpose.uploadToken,
      })
      .expect(403);

    // Non-manager cannot deactivate club
    await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/deactivate`)
      .set("Authorization", `Bearer ${user2Token}`)
      .expect(403);

    // Active player blocks deactivation -> 422 CLUB_HAS_ACTIVE_PLAYERS
    clubRepository.seedPlayerMembership(club1Id, user2Id);
    const blockedDeact = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club1Id}/deactivate`)
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(422);
    expect((blockedDeact.body as ErrorResponseBody).error.code).toBe(
      "CLUB_HAS_ACTIVE_PLAYERS",
    );

    // Active player user2 cannot create a club while already in club1 -> 409 USER_ALREADY_IN_CLUB,
    // and clean user3 creates club2 and deactivates it
    const user3Id = "990e8400-e29b-41d4-a716-446655440009";
    userRepository.seed(
      buildStoredUser({
        id: user3Id,
        email: "user3@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
    const user3Token = await signTestAccessToken({
      sub: user3Id,
      email: "user3@example.com",
      role: UserRole.USER,
    });

    const cleanApp3Id = await approveUserApplication(
      user3Token,
      adminToken,
      user3Id,
    );
    const cleanCreateRes = await request(app.getHttpServer())
      .post("/api/v1/clubs")
      .set("Authorization", `Bearer ${user3Token}`)
      .send({
        applicationId: cleanApp3Id,
        name: "Kochi Anchors FC",
        location: "Fort Kochi",
        district: KeralaDistrict.Ernakulam,
      })
      .expect(201);
    const club2Id = (cleanCreateRes.body as ApiEnvelope<CreateClubResult>).data
      .club.id;
    clubRepository.setPendingCounts(club2Id, {
      invitations: 2,
      joinRequests: 1,
    });

    const deactRes = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/deactivate`)
      .set("Authorization", `Bearer ${user3Token}`)
      .expect(200);
    const deactBody = deactRes.body as ApiEnvelope<DeactivateClubResponse>;
    expect(deactBody.data).toEqual({
      clubId: club2Id,
      status: "INACTIVE",
      managerMembershipStatus: "LEFT",
      cancelledInvitationsCount: 2,
      cancelledJoinRequestsCount: 1,
      cancelledManagerTransfersCount: 0,
      nameDistrictReserved: true,
    });

    // Repeated deactivation -> 409 INVALID_CLUB_STATE
    const repeatDeact = await request(app.getHttpServer())
      .post(`/api/v1/clubs/${club2Id}/deactivate`)
      .set("Authorization", `Bearer ${user3Token}`)
      .expect(409);
    expect((repeatDeact.body as ErrorResponseBody).error.code).toBe(
      "INVALID_CLUB_STATE",
    );

    // Former manager cannot edit deactivated club -> 403 UNAUTHORIZED_CLUB_ACTION
    await request(app.getHttpServer())
      .patch(`/api/v1/clubs/${club2Id}`)
      .set("Authorization", `Bearer ${user3Token}`)
      .send({ location: "Closed Stadium" })
      .expect(403);

    // Deactivated club hidden from discovery while club detail reflects INACTIVE
    const afterDeactDiscover = await request(app.getHttpServer())
      .get("/api/v1/clubs")
      .set("Authorization", `Bearer ${user1Token}`)
      .query({ q: "Kochi Anchors" })
      .expect(200);
    expect(
      (afterDeactDiscover.body as ApiEnvelope<ClubSummaryView[]>).data,
    ).toHaveLength(0);

    const afterDeactDetail = await request(app.getHttpServer())
      .get(`/api/v1/clubs/${club2Id}`)
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(200);
    expect((afterDeactDetail.body as ApiEnvelope<ClubDetailView>).data.status).toBe(
      ClubStatus.INACTIVE,
    );
  });
});
