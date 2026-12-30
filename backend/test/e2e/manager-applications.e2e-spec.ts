import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import type { CreatePresignedUploadResult } from "../../src/application/dto/create-presigned-upload.dto";
import type {
  AdminListManagerApplicationsResult,
  AdminManagerApplicationDetailResult,
  ApproveManagerApplicationResult,
  ManagerApplicationProofUrlResult,
  ManagerApplicationView,
  OwnManagerApplicationsResult,
  RejectManagerApplicationResult,
} from "../../src/application/dto/manager-applications.dto";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { KeralaDistrict } from "../../src/domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../src/domain/enums/manager-application-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { AdminManagerApplicationPaginationMeta } from "../../src/domain/repositories/manager-application.repository.interface";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
} from "../factories/user.factory";
import type { FakeFileStorageService } from "../fakes/fake-file-storage.service";
import type { InMemoryManagerApplicationRepository } from "../fakes/in-memory-manager-application.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface ApiEnvelope<T> {
  success: true;
  data: T;
  pagination?: AdminManagerApplicationPaginationMeta;
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

function buildValidMinimalPdf(): Uint8Array {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
    "latin1",
  );
}

describe("Manager Applications & Admin Review (e2e)", () => {
  const user1Id = DEFAULT_TEST_USER_ID;
  const user2Id = "660e8400-e29b-41d4-a716-446655440001";
  const adminId = "770e8400-e29b-41d4-a716-446655440002";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let fileStorageService: FakeFileStorageService;
  let managerApplicationRepository: InMemoryManagerApplicationRepository;

  async function seedPresignedPdfProof(
    token: string,
    ownerUserId: string,
  ): Promise<{ objectKey: string; uploadToken: string }> {
    const pdfBytes = buildValidMinimalPdf();
    const presignRes = await request(app.getHttpServer())
      .post("/api/v1/uploads/presign")
      .set("Authorization", `Bearer ${token}`)
      .send({
        purpose: "MANAGER_PROOF_DOCUMENT",
        contentType: "application/pdf",
        fileSize: pdfBytes.byteLength,
      })
      .expect(200);

    const presignBody = presignRes.body as ApiEnvelope<CreatePresignedUploadResult>;
    fileStorageService.seedObject("private", presignBody.data.objectKey, pdfBytes, {
      contentType: "application/pdf",
      metadata: {
        "owner-id": ownerUserId,
        purpose: "MANAGER_PROOF_DOCUMENT",
      },
    });

    return {
      objectKey: presignBody.data.objectKey,
      uploadToken: presignBody.data.uploadToken,
    };
  }

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    fileStorageService = ctx.fileStorageService;
    managerApplicationRepository = ctx.managerApplicationRepository;

    userRepository.seed(
      buildStoredUser({
        id: user1Id,
        email: "applicant1@example.com",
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
        email: "applicant2@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-u2",
          userId: user2Id,
          userName: "arjun_kozhikode",
          displayName: "Arjun Nair",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kozhikode",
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
        profile: {
          id: "profile-admin",
          userId: adminId,
          userName: "trytrial_admin",
          displayName: "TryTrial Admin",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: null,
          bio: null,
          location: "Kochi",
          showOnlineStatus: false,
          lastSeenAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("supports end-to-end submission, status history, private proof URL access, admin review, cooldown, and replay protection", async () => {
    const user1Token = await signTestAccessToken({
      sub: user1Id,
      email: "applicant1@example.com",
      role: UserRole.USER,
    });
    const user2Token = await signTestAccessToken({
      sub: user2Id,
      email: "applicant2@example.com",
      role: UserRole.USER,
    });
    const adminToken = await signTestAccessToken({
      sub: adminId,
      email: "admin@example.com",
      role: UserRole.ADMIN,
    });

    // 1. User 1 submits an application with a presigned PDF proof
    const proof1 = await seedPresignedPdfProof(user1Token, user1Id);
    const submit1Res = await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        reason: "Founder of grassroots football academy",
        proofDocumentKey: proof1.objectKey,
        proofUploadToken: proof1.uploadToken,
        proposedClubName: "Malabar Strikers FC",
        proposedDescription: "Senior and youth amateur club",
        proposedLocation: "Calicut Beach Road",
        proposedDistrict: KeralaDistrict.Kozhikode,
        proposedContactEmail: "Club@Malabar.in",
        proposedContactPhone: "+919876543210",
      })
      .expect(201);

    const submit1Body = submit1Res.body as ApiEnvelope<ManagerApplicationView>;
    const app1Id = submit1Body.data.id;
    expect(submit1Body.data.status).toBe(ManagerApplicationStatus.PENDING);
    expect(submit1Body.data.hasProofDocument).toBe(true);
    expect(submit1Body.data.proposedContactEmail).toBe("club@malabar.in");
    expect("proofDocumentUrl" in submit1Body.data).toBe(false);
    // Staging cleaned up and private proof promoted
    expect(fileStorageService.hasObject("private", proof1.objectKey)).toBe(false);
    const rawApp1 = managerApplicationRepository
      .getRawApplications()
      .find((item) => item.id === app1Id);
    expect(rawApp1?.proofDocumentUrl).toMatch(
      new RegExp(`^private/manager-proofs/${user1Id}/[0-9a-f-]{36}\\.pdf$`),
    );

    // 2. Duplicate pending submission by User 1 fails with 409 MANAGER_APPLICATION_PENDING
    const duplicateRes = await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${user1Token}`)
      .send({
        proofDocumentKey: proof1.objectKey,
        proofUploadToken: proof1.uploadToken,
        proposedClubName: "Duplicate FC",
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
      })
      .expect(409);
    expect((duplicateRes.body as ErrorResponseBody).error.code).toBe(
      "MANAGER_APPLICATION_PENDING",
    );

    // 3. User 1 retrieves own application history
    const meRes = await request(app.getHttpServer())
      .get("/api/v1/manager-applications/me")
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(200);
    const meBody = meRes.body as ApiEnvelope<OwnManagerApplicationsResult>;
    expect(meBody.data.currentStatus).toBe(ManagerApplicationStatus.PENDING);
    expect(meBody.data.eligibleToReapplyAt).toBeNull();
    expect(meBody.data.applications).toHaveLength(1);
    expect(meBody.data.applications[0]?.id).toBe(app1Id);

    // 4. User 1 retrieves their own short-lived proof download URL
    const proofUrlOwnerRes = await request(app.getHttpServer())
      .get(`/api/v1/manager-applications/${app1Id}/proof-url`)
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(200);
    const proofUrlOwnerBody =
      proofUrlOwnerRes.body as ApiEnvelope<ManagerApplicationProofUrlResult>;
    expect(proofUrlOwnerBody.data.expiresInSeconds).toBe(300);
    expect(proofUrlOwnerBody.data.downloadUrl).toContain(
      "private/manager-proofs/",
    );

    // 5. Another USER cannot retrieve User 1's proof download URL
    await request(app.getHttpServer())
      .get(`/api/v1/manager-applications/${app1Id}/proof-url`)
      .set("Authorization", `Bearer ${user2Token}`)
      .expect(403);

    // 6. Normal USER cannot access admin endpoints
    await request(app.getHttpServer())
      .get("/api/v1/admin/manager-applications")
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app1Id}/approve`)
      .set("Authorization", `Bearer ${user1Token}`)
      .expect(403);

    // User 2 submits a second application so we test both approve and reject + search
    const proof2 = await seedPresignedPdfProof(user2Token, user2Id);
    const submit2Res = await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${user2Token}`)
      .send({
        proofDocumentKey: proof2.objectKey,
        proofUploadToken: proof2.uploadToken,
        proposedClubName: "Kochi Rovers FC",
        proposedLocation: "Fort Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
      })
      .expect(201);
    const app2Id = (submit2Res.body as ApiEnvelope<ManagerApplicationView>).data
      .id;

    // 7. ADMIN views the queue and filters by q
    const queueRes = await request(app.getHttpServer())
      .get("/api/v1/admin/manager-applications")
      .set("Authorization", `Bearer ${adminToken}`)
      .query({ status: "PENDING", page: 1, limit: 10, sortOrder: "asc" })
      .expect(200);
    const queueBody = queueRes.body as ApiEnvelope<
      AdminListManagerApplicationsResult["items"]
    >;
    expect(queueBody.data).toHaveLength(2);
    expect(queueBody.pagination?.totalItems).toBe(2);

    const searchRes = await request(app.getHttpServer())
      .get("/api/v1/admin/manager-applications")
      .set("Authorization", `Bearer ${adminToken}`)
      .query({ q: "Rovers" })
      .expect(200);
    expect(
      (searchRes.body as ApiEnvelope<AdminListManagerApplicationsResult["items"]>)
        .data,
    ).toHaveLength(1);

    // 8. ADMIN views application details and can inspect proof download URL
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/manager-applications/${app1Id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const detailBody =
      detailRes.body as ApiEnvelope<AdminManagerApplicationDetailResult>;
    expect(detailBody.data.applicant.email).toBe("applicant1@example.com");
    expect("passwordHash" in detailBody.data.applicant).toBe(false);
    expect("proofDocumentUrl" in detailBody.data).toBe(false);

    await request(app.getHttpServer())
      .get(`/api/v1/manager-applications/${app1Id}/proof-url`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    // 9. ADMIN approves Application 1
    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app1Id}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const approveBody =
      approveRes.body as ApiEnvelope<ApproveManagerApplicationResult>;
    expect(approveBody.data.status).toBe(ManagerApplicationStatus.APPROVED);
    expect(approveBody.data.reviewedBy).toBe(adminId);
    expect(approveBody.data.clubId).toBeNull();

    // 10. Repeated approval and reject-after-approve fail with 409 INVALID_APPLICATION_STATE
    const repeatApproveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app1Id}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(409);
    expect((repeatApproveRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_APPLICATION_STATE",
    );

    const rejectAfterApproveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app1Id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ rejectionReason: "Too late" })
      .expect(409);
    expect((rejectAfterApproveRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_APPLICATION_STATE",
    );

    // 11. Reject requires non-empty rejectionReason, then ADMIN rejects Application 2
    await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app2Id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ rejectionReason: "   " })
      .expect(400);

    const rejectRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/manager-applications/${app2Id}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ rejectionReason: "Affiliation certificate is illegible." })
      .expect(200);
    const rejectBody =
      rejectRes.body as ApiEnvelope<RejectManagerApplicationResult>;
    expect(rejectBody.data.status).toBe(ManagerApplicationStatus.REJECTED);
    expect(rejectBody.data.rejectionReason).toBe(
      "Affiliation certificate is illegible.",
    );
    expect(typeof rejectBody.data.eligibleToReapplyAt).toBe("string");

    // 12. User 2 reapplication during 30-day cooldown fails with 409 MANAGER_APPLICATION_COOLDOWN
    const freshProof2 = await seedPresignedPdfProof(user2Token, user2Id);
    const cooldownRes = await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${user2Token}`)
      .send({
        proofDocumentKey: freshProof2.objectKey,
        proofUploadToken: freshProof2.uploadToken,
        proposedClubName: "Retry FC",
        proposedLocation: "Fort Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
      })
      .expect(409);
    expect((cooldownRes.body as ErrorResponseBody).error.code).toBe(
      "MANAGER_APPLICATION_COOLDOWN",
    );

    // 13. Invalid/arbitrary proof key or cross-user proof token is rejected (403 FORBIDDEN)
    const user3Id = "990e8400-e29b-41d4-a716-446655440009";
    userRepository.seed(
      buildStoredUser({
        id: user3Id,
        email: "applicant3@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
    const user3Token = await signTestAccessToken({
      sub: user3Id,
      email: "applicant3@example.com",
      role: UserRole.USER,
    });

    await request(app.getHttpServer())
      .post("/api/v1/manager-applications")
      .set("Authorization", `Bearer ${user3Token}`)
      .send({
        proofDocumentKey: rawApp1?.proofDocumentUrl ?? "private/manager-proofs/spoof.pdf",
        proofUploadToken: proof1.uploadToken,
        proposedClubName: "Spoofed Proof FC",
        proposedLocation: "Kollam",
        proposedDistrict: KeralaDistrict.Kollam,
      })
      .expect(403);
  });
});
