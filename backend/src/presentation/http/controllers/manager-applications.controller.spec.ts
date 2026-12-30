import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { GetManagerApplicationProofUrlUseCase } from "../../../application/use-cases/get-manager-application-proof-url.use-case";
import { GetOwnManagerApplicationsUseCase } from "../../../application/use-cases/get-own-manager-applications.use-case";
import { SubmitManagerApplicationUseCase } from "../../../application/use-cases/submit-manager-application.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../../domain/enums/manager-application-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { ManagerApplicationsController } from "./manager-applications.controller";

describe("ManagerApplicationsController", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const applicationId = "880e8400-e29b-41d4-a716-446655440003";

  let controller: ManagerApplicationsController;
  let submitUseCase: jest.Mocked<
    Pick<SubmitManagerApplicationUseCase, "execute">
  >;
  let ownUseCase: jest.Mocked<Pick<GetOwnManagerApplicationsUseCase, "execute">>;
  let proofUrlUseCase: jest.Mocked<
    Pick<GetManagerApplicationProofUrlUseCase, "execute">
  >;

  beforeEach(async () => {
    submitUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: applicationId,
        userId,
        reason: null,
        hasProofDocument: true,
        proposedClubName: "Malabar Strikers FC",
        proposedDescription: null,
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
        proposedContactEmail: null,
        proposedContactPhone: null,
        proposedLogoUrl: null,
        proposedCoverImageUrl: null,
        status: ManagerApplicationStatus.PENDING,
        reviewedAt: null,
        rejectionReason: null,
        eligibleToReapplyAt: null,
        clubId: null,
        createdAt: "2026-12-30T10:00:00.000Z",
        updatedAt: "2026-12-30T10:00:00.000Z",
      }),
    };
    ownUseCase = {
      execute: jest.fn().mockResolvedValue({
        currentStatus: null,
        eligibleToReapplyAt: null,
        applications: [],
      }),
    };
    proofUrlUseCase = {
      execute: jest.fn().mockResolvedValue({
        downloadUrl: "https://private.example.com/signed",
        expiresInSeconds: 300,
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ManagerApplicationsController],
      providers: [
        { provide: SubmitManagerApplicationUseCase, useValue: submitUseCase },
        { provide: GetOwnManagerApplicationsUseCase, useValue: ownUseCase },
        {
          provide: GetManagerApplicationProofUrlUseCase,
          useValue: proofUrlUseCase,
        },
      ],
    }).compile();

    controller = moduleRef.get(ManagerApplicationsController);
  });

  it("protects controller routes with JwtAuthGuard and ZodValidationPipe on POST", () => {
    const classGuards = Reflect.getMetadata(
      GUARDS_METADATA,
      ManagerApplicationsController,
    ) as unknown[];
    const submitPipes = Reflect.getMetadata(
      PIPES_METADATA,
      ManagerApplicationsController.prototype.submitApplication,
    ) as unknown[];

    expect(classGuards).toEqual([JwtAuthGuard]);
    expect(submitPipes).toEqual([ZodValidationPipe]);
  });

  it("delegates submit, own applications, and proof URL endpoints cleanly", async () => {
    const req = {
      requestId: "req-1",
      user: {
        userId,
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    };

    const created = await controller.submitApplication(
      {
        proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
        proofUploadToken: "token",
        proposedClubName: "Malabar Strikers FC",
        proposedLocation: "Calicut Beach",
        proposedDistrict: KeralaDistrict.Kozhikode,
      },
      req,
    );
    expect(created.success).toBe(true);
    expect(submitUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ userId }),
    );

    const own = await controller.getOwnApplications(req);
    expect(own.success).toBe(true);
    expect(ownUseCase.execute).toHaveBeenCalledWith(userId);

    const proof = await controller.getProofDownloadUrl(applicationId, req);
    expect(proof.data.expiresInSeconds).toBe(300);
    expect(proofUrlUseCase.execute).toHaveBeenCalledWith({
      applicationId,
      requesterUserId: userId,
      requesterRole: UserRole.USER,
    });

    await expect(
      controller.getOwnApplications({ requestId: "missing-user" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });
});
