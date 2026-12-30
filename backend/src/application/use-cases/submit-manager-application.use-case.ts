import type { ManagerApplicationEntity } from "../../domain/entities/manager-application.entity";
import { ManagerApplicationStatus } from "../../domain/enums/manager-application-status.enum";
import { computeManagerApplicationEligibleAt } from "../../domain/policies/manager-application.policy";
import type { IManagerApplicationRepository } from "../../domain/repositories/manager-application.repository.interface";
import type {
  ManagerApplicationView,
  SubmitManagerApplicationCommand,
} from "../dto/manager-applications.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type {
  ClubMediaStorageService,
  PromotedPrivateProofDocument,
  PromotedPublicClubMedia,
} from "../uploads/club-media-storage.service";

export function toManagerApplicationView(
  entity: ManagerApplicationEntity,
  fileStorageService: Pick<IFileStorageService, "resolvePublicUrl">,
): ManagerApplicationView {
  const eligibleToReapplyAt =
    entity.status === ManagerApplicationStatus.REJECTED &&
    entity.reviewedAt !== null
      ? computeManagerApplicationEligibleAt(entity.reviewedAt).toISOString()
      : null;

  return {
    id: entity.id,
    userId: entity.userId,
    reason: entity.reason,
    hasProofDocument: entity.proofDocumentUrl.trim().length > 0,
    proposedClubName: entity.proposedClubName,
    proposedDescription: entity.proposedDescription,
    proposedLocation: entity.proposedLocation,
    proposedDistrict: entity.proposedDistrict,
    proposedContactEmail: entity.proposedContactEmail,
    proposedContactPhone: entity.proposedContactPhone,
    proposedLogoUrl: entity.proposedLogoUrl
      ? fileStorageService.resolvePublicUrl(entity.proposedLogoUrl)
      : null,
    proposedCoverImageUrl: entity.proposedCoverImageUrl
      ? fileStorageService.resolvePublicUrl(entity.proposedCoverImageUrl)
      : null,
    status: entity.status,
    reviewedAt: entity.reviewedAt ? entity.reviewedAt.toISOString() : null,
    rejectionReason: entity.rejectionReason,
    eligibleToReapplyAt,
    clubId: entity.clubId,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export class SubmitManagerApplicationUseCase {
  constructor(
    private readonly managerApplicationRepository: Pick<
      IManagerApplicationRepository,
      "assertSubmissionEligible" | "createApplicationAtomic"
    >,
    private readonly clubMediaStorageService: Pick<
      ClubMediaStorageService,
      "promoteManagerProofDocument" | "promoteClubMedia"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: SubmitManagerApplicationCommand,
  ): Promise<ManagerApplicationView> {
    // Fail fast on account status, active manager membership, pending app, or 30d cooldown
    // before promoting or consuming the single-use staging upload token.
    await this.managerApplicationRepository.assertSubmissionEligible(
      command.userId,
    );

    let promotedProof: PromotedPrivateProofDocument | null = null;
    let promotedLogo: PromotedPublicClubMedia | null = null;
    let promotedCover: PromotedPublicClubMedia | null = null;

    try {
      promotedProof =
        await this.clubMediaStorageService.promoteManagerProofDocument({
          userId: command.userId,
          objectKey: command.proofDocumentKey,
          uploadToken: command.proofUploadToken,
        });

      if (command.proposedLogoKey && command.proposedLogoUploadToken) {
        promotedLogo = await this.clubMediaStorageService.promoteClubMedia({
          userId: command.userId,
          purpose: "CLUB_LOGO",
          objectKey: command.proposedLogoKey,
          uploadToken: command.proposedLogoUploadToken,
        });
      }

      if (
        command.proposedCoverImageKey &&
        command.proposedCoverImageUploadToken
      ) {
        promotedCover = await this.clubMediaStorageService.promoteClubMedia({
          userId: command.userId,
          purpose: "CLUB_COVER_IMAGE",
          objectKey: command.proposedCoverImageKey,
          uploadToken: command.proposedCoverImageUploadToken,
        });
      }

      const created =
        await this.managerApplicationRepository.createApplicationAtomic({
          userId: command.userId,
          reason: command.reason ?? null,
          proofDocumentUrl: promotedProof.objectKey,
          proposedClubName: command.proposedClubName,
          proposedDescription: command.proposedDescription ?? null,
          proposedLocation: command.proposedLocation,
          proposedDistrict: command.proposedDistrict,
          proposedContactEmail: command.proposedContactEmail ?? null,
          proposedContactPhone: command.proposedContactPhone ?? null,
          proposedLogoUrl: promotedLogo?.objectKey ?? null,
          proposedCoverImageUrl: promotedCover?.objectKey ?? null,
        });

      await Promise.allSettled([
        promotedProof.cleanupStaging(),
        ...(promotedLogo ? [promotedLogo.cleanupStaging()] : []),
        ...(promotedCover ? [promotedCover.cleanupStaging()] : []),
      ]);

      this.logger.info("Manager application submitted", {
        applicationId: created.id,
        userId: command.userId,
        proposedDistrict: created.proposedDistrict,
      });

      return toManagerApplicationView(created, this.fileStorageService);
    } catch (error) {
      await Promise.allSettled([
        ...(promotedProof
          ? [
              promotedProof.rollbackPromotedObject(),
              promotedProof.cleanupStaging(),
            ]
          : []),
        ...(promotedLogo
          ? [
              promotedLogo.rollbackPromotedObject(),
              promotedLogo.cleanupStaging(),
            ]
          : []),
        ...(promotedCover
          ? [
              promotedCover.rollbackPromotedObject(),
              promotedCover.cleanupStaging(),
            ]
          : []),
      ]);
      throw error;
    }
  }
}
