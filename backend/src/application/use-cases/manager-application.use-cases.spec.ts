import { ManagerApplicationStatus } from "../../domain/enums/manager-application-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import {
  FileValidationFailedException,
  ForbiddenActionException,
  InvalidApplicationStateException,
  ManagerApplicationCooldownException,
  ManagerApplicationPendingException,
  ResourceNotFoundException,
  UploadAuthorizationException,
} from "../../domain/exceptions/domain.exception";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { ClubMediaStorageService } from "../uploads/club-media-storage.service";
import { AdminApproveManagerApplicationUseCase } from "./admin-approve-manager-application.use-case";
import { AdminGetManagerApplicationDetailUseCase } from "./admin-get-manager-application-detail.use-case";
import { AdminListManagerApplicationsUseCase } from "./admin-list-manager-applications.use-case";
import { AdminRejectManagerApplicationUseCase } from "./admin-reject-manager-application.use-case";
import { GetManagerApplicationProofUrlUseCase } from "./get-manager-application-proof-url.use-case";
import { GetOwnManagerApplicationsUseCase } from "./get-own-manager-applications.use-case";
import { SubmitManagerApplicationUseCase } from "./submit-manager-application.use-case";

describe("ManagerApplication use cases", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const otherUserId = "660e8400-e29b-41d4-a716-446655440001";
  const adminUserId = "770e8400-e29b-41d4-a716-446655440002";
  const applicationId = "880e8400-e29b-41d4-a716-446655440003";
  const now = new Date("2026-12-30T10:00:00.000Z");

  const baseEntity = {
    id: applicationId,
    userId,
    reason: "Academy coach",
    proofDocumentUrl: `private/manager-proofs/${userId}/final-proof.pdf`,
    proposedClubName: "Malabar Strikers FC",
    proposedDescription: "Local grassroots club",
    proposedLocation: "Calicut Beach",
    proposedDistrict: KeralaDistrict.Kozhikode,
    proposedContactEmail: "club@example.com",
    proposedContactPhone: "+919876543210",
    proposedLogoUrl: null,
    proposedCoverImageUrl: null,
    status: ManagerApplicationStatus.PENDING,
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    clubId: null,
    createdAt: now,
    updatedAt: now,
  };

  let repo: jest.Mocked<IManagerApplicationRepository>;
  let clubMediaStorageService: jest.Mocked<
    Pick<
      ClubMediaStorageService,
      | "promoteManagerProofDocument"
      | "promoteClubMedia"
      | "createPresignedProofDownloadUrl"
    >
  >;
  let fileStorageService: jest.Mocked<
    Pick<IFileStorageService, "headObject" | "resolvePublicUrl">
  >;
  let logger: jest.Mocked<IAppLogger>;

  beforeEach(() => {
    repo = {
      assertSubmissionEligible: jest.fn().mockResolvedValue(undefined),
      createApplicationAtomic: jest.fn().mockResolvedValue(baseEntity),
      listByUserId: jest.fn().mockResolvedValue([baseEntity]),
      findById: jest.fn().mockResolvedValue(baseEntity),
      listForAdmin: jest.fn().mockResolvedValue({
        items: [
          {
            id: applicationId,
            status: ManagerApplicationStatus.PENDING,
            proposedClubName: "Malabar Strikers FC",
            proposedLocation: "Calicut Beach",
            proposedDistrict: KeralaDistrict.Kozhikode,
            createdAt: now,
            reviewedAt: null,
            applicant: {
              userId,
              userName: "rahul_kerala",
              displayName: "Rahul Menon",
            },
          },
        ],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
      findAdminDetailById: jest.fn().mockResolvedValue({
        ...baseEntity,
        applicant: {
          userId,
          email: "player@example.com",
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          status: AccountStatus.ACTIVE,
        },
      }),
      approveApplication: jest.fn().mockResolvedValue({
        ...baseEntity,
        status: ManagerApplicationStatus.APPROVED,
        reviewedBy: adminUserId,
        reviewedAt: now,
      }),
      rejectApplication: jest.fn().mockResolvedValue({
        ...baseEntity,
        status: ManagerApplicationStatus.REJECTED,
        reviewedBy: adminUserId,
        reviewedAt: now,
        rejectionReason: "Illegible affiliation document",
      }),
    };

    clubMediaStorageService = {
      promoteManagerProofDocument: jest.fn().mockResolvedValue({
        objectKey: `private/manager-proofs/${userId}/final-proof.pdf`,
        mimeType: "application/pdf",
        cleanupStaging: jest.fn().mockResolvedValue(undefined),
        rollbackPromotedObject: jest.fn().mockResolvedValue(undefined),
      }),
      promoteClubMedia: jest.fn(),
      createPresignedProofDownloadUrl: jest.fn().mockResolvedValue({
        downloadUrl: `https://trytrial-test-private.s3.us-east-1.amazonaws.com/private/manager-proofs/${userId}/final-proof.pdf?X-Amz-Expires=300`,
        expiresInSeconds: 300,
      }),
    };

    fileStorageService = {
      headObject: jest.fn().mockResolvedValue({
        contentLength: 1024,
        contentType: "application/pdf",
        metadata: { "owner-id": userId },
      }),
      resolvePublicUrl: jest
        .fn()
        .mockImplementation((key: string) => `https://cdn.trytrial.dev/${key}`),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
  });

  it("submits application, promotes proof privately, cleans up staging, and hides proof storage key", async () => {
    const useCase = new SubmitManagerApplicationUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    const view = await useCase.execute({
      userId,
      reason: "Academy coach",
      proofDocumentKey: `staging/manager-proofs/${userId}/staging.pdf`,
      proofUploadToken: "valid-token",
      proposedClubName: "Malabar Strikers FC",
      proposedLocation: "Calicut Beach",
      proposedDistrict: KeralaDistrict.Kozhikode,
    });

    expect(repo.assertSubmissionEligible).toHaveBeenCalledWith(userId);
    expect(
      clubMediaStorageService.promoteManagerProofDocument,
    ).toHaveBeenCalledWith({
      userId,
      objectKey: `staging/manager-proofs/${userId}/staging.pdf`,
      uploadToken: "valid-token",
    });
    expect(view.status).toBe(ManagerApplicationStatus.PENDING);
    expect(view.hasProofDocument).toBe(true);
    expect("proofDocumentUrl" in view).toBe(false);
  });

  it("fails fast on cooldown or pending duplicate before consuming proof upload token", async () => {
    const eligibleAt = new Date("2027-01-25T00:00:00.000Z");
    repo.assertSubmissionEligible.mockRejectedValueOnce(
      new ManagerApplicationCooldownException(eligibleAt),
    );

    const useCase = new SubmitManagerApplicationUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    await expect(
      useCase.execute({
        userId,
        proofDocumentKey: `staging/manager-proofs/${userId}/staging.pdf`,
        proofUploadToken: "valid-token",
        proposedClubName: "Malabar Strikers FC",
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
      }),
    ).rejects.toBeInstanceOf(ManagerApplicationCooldownException);

    expect(
      clubMediaStorageService.promoteManagerProofDocument,
    ).not.toHaveBeenCalled();
  });

  it("rolls back promoted private proof object when concurrent submission fails in database", async () => {
    const rollbackFn = jest.fn().mockResolvedValue(undefined);
    const cleanupFn = jest.fn().mockResolvedValue(undefined);
    clubMediaStorageService.promoteManagerProofDocument.mockResolvedValueOnce({
      objectKey: `private/manager-proofs/${userId}/final-proof.pdf`,
      mimeType: "application/pdf",
      cleanupStaging: cleanupFn,
      rollbackPromotedObject: rollbackFn,
    });
    repo.createApplicationAtomic.mockRejectedValueOnce(
      new ManagerApplicationPendingException(),
    );

    const useCase = new SubmitManagerApplicationUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    await expect(
      useCase.execute({
        userId,
        proofDocumentKey: `staging/manager-proofs/${userId}/staging.pdf`,
        proofUploadToken: "valid-token",
        proposedClubName: "Malabar Strikers FC",
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
      }),
    ).rejects.toBeInstanceOf(ManagerApplicationPendingException);

    expect(rollbackFn).toHaveBeenCalledTimes(1);
    expect(cleanupFn).toHaveBeenCalledTimes(1);
  });

  it("propagates invalid proof token or corrupt proof exceptions without creating DB row", async () => {
    clubMediaStorageService.promoteManagerProofDocument.mockRejectedValueOnce(
      new UploadAuthorizationException("Token expired"),
    );

    const useCase = new SubmitManagerApplicationUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    await expect(
      useCase.execute({
        userId,
        proofDocumentKey: `staging/manager-proofs/${userId}/staging.pdf`,
        proofUploadToken: "expired-token",
        proposedClubName: "Malabar Strikers FC",
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);
    expect(repo.createApplicationAtomic).not.toHaveBeenCalled();

    clubMediaStorageService.promoteManagerProofDocument.mockRejectedValueOnce(
      new FileValidationFailedException("Corrupt PDF"),
    );
    await expect(
      useCase.execute({
        userId,
        proofDocumentKey: `staging/manager-proofs/${userId}/staging.pdf`,
        proofUploadToken: "valid-token",
        proposedClubName: "Malabar Strikers FC",
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("returns own application history and computes rejection cooldown timestamp", async () => {
    const rejectedEntity = {
      ...baseEntity,
      status: ManagerApplicationStatus.REJECTED,
      reviewedBy: adminUserId,
      reviewedAt: now,
      rejectionReason: "Illegible proof",
    };
    repo.listByUserId.mockResolvedValueOnce([rejectedEntity]);

    const useCase = new GetOwnManagerApplicationsUseCase(
      repo,
      fileStorageService,
    );
    const result = await useCase.execute(userId);

    expect(result.currentStatus).toBe(ManagerApplicationStatus.REJECTED);
    expect(result.eligibleToReapplyAt).toBe("2027-01-29T10:00:00.000Z");
    expect(result.applications).toHaveLength(1);
    expect(result.applications[0]?.hasProofDocument).toBe(true);
    expect("proofDocumentUrl" in (result.applications[0] ?? {})).toBe(false);
  });

  it("enforces owner or ADMIN authorization and object existence on proof download URL", async () => {
    const useCase = new GetManagerApplicationProofUrlUseCase(
      repo,
      fileStorageService,
      clubMediaStorageService,
      logger,
    );

    const ownerResult = await useCase.execute({
      applicationId,
      requesterUserId: userId,
      requesterRole: UserRole.USER,
    });
    expect(ownerResult.expiresInSeconds).toBe(300);

    await useCase.execute({
      applicationId,
      requesterUserId: adminUserId,
      requesterRole: UserRole.ADMIN,
    });
    expect(
      clubMediaStorageService.createPresignedProofDownloadUrl,
    ).toHaveBeenCalledTimes(2);

    await expect(
      useCase.execute({
        applicationId,
        requesterUserId: otherUserId,
        requesterRole: UserRole.USER,
      }),
    ).rejects.toBeInstanceOf(ForbiddenActionException);

    fileStorageService.headObject.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({
        applicationId,
        requesterUserId: userId,
        requesterRole: UserRole.USER,
      }),
    ).rejects.toBeInstanceOf(ResourceNotFoundException);

    repo.findById.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({
        applicationId,
        requesterUserId: userId,
        requesterRole: UserRole.USER,
      }),
    ).rejects.toBeInstanceOf(ResourceNotFoundException);
  });

  it("handles admin list, details, approve, reject, and concurrent/repeated state errors", async () => {
    const listUseCase = new AdminListManagerApplicationsUseCase(repo);
    const listRes = await listUseCase.execute({
      status: ManagerApplicationStatus.PENDING,
      q: "Malabar",
      page: 1,
      limit: 20,
      sortOrder: "asc",
    });
    expect(listRes.items).toHaveLength(1);
    expect(listRes.pagination.totalItems).toBe(1);

    const detailUseCase = new AdminGetManagerApplicationDetailUseCase(
      repo,
      fileStorageService,
    );
    const detail = await detailUseCase.execute(applicationId);
    expect(detail.hasProofDocument).toBe(true);
    expect("proofDocumentUrl" in detail).toBe(false);
    expect(detail.applicant.email).toBe("player@example.com");

    const approveUseCase = new AdminApproveManagerApplicationUseCase(
      repo,
      logger,
    );
    const approved = await approveUseCase.execute({
      applicationId,
      adminUserId,
    });
    expect(approved.status).toBe(ManagerApplicationStatus.APPROVED);
    expect(approved.clubId).toBeNull();

    const rejectUseCase = new AdminRejectManagerApplicationUseCase(
      repo,
      logger,
    );
    const rejected = await rejectUseCase.execute({
      applicationId,
      adminUserId,
      rejectionReason: "Illegible affiliation document",
    });
    expect(rejected.status).toBe(ManagerApplicationStatus.REJECTED);
    expect(rejected.eligibleToReapplyAt).toBe("2027-01-29T10:00:00.000Z");

    repo.approveApplication.mockRejectedValueOnce(
      new InvalidApplicationStateException(),
    );
    await expect(
      approveUseCase.execute({ applicationId, adminUserId }),
    ).rejects.toBeInstanceOf(InvalidApplicationStateException);
  });
});
