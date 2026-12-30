import { ResourceNotFoundException } from "../../domain/exceptions/domain.exception";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type { AdminManagerApplicationDetailResult } from "../dto/manager-applications.dto";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";

export class AdminGetManagerApplicationDetailUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "findAdminDetailById"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(
    applicationId: string,
  ): Promise<AdminManagerApplicationDetailResult> {
    const detail =
      await this.managerApplicationRepository.findAdminDetailById(
        applicationId,
      );

    if (!detail) {
      throw new ResourceNotFoundException("Manager application was not found.");
    }

    return {
      id: detail.id,
      status: detail.status,
      reason: detail.reason,
      hasProofDocument: detail.proofDocumentUrl.trim().length > 0,
      proposedClubName: detail.proposedClubName,
      proposedDescription: detail.proposedDescription,
      proposedLocation: detail.proposedLocation,
      proposedDistrict: detail.proposedDistrict,
      proposedContactEmail: detail.proposedContactEmail,
      proposedContactPhone: detail.proposedContactPhone,
      proposedLogoUrl: detail.proposedLogoUrl
        ? this.fileStorageService.resolvePublicUrl(detail.proposedLogoUrl)
        : null,
      proposedCoverImageUrl: detail.proposedCoverImageUrl
        ? this.fileStorageService.resolvePublicUrl(detail.proposedCoverImageUrl)
        : null,
      reviewedBy: detail.reviewedBy,
      reviewedAt: detail.reviewedAt ? detail.reviewedAt.toISOString() : null,
      rejectionReason: detail.rejectionReason,
      clubId: detail.clubId,
      createdAt: detail.createdAt.toISOString(),
      updatedAt: detail.updatedAt.toISOString(),
      applicant: detail.applicant,
    };
  }
}
