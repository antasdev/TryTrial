import type { IClubRepository } from "../../domain/repositories/club.repository.interface";
import type { ClubDetailView, UpdateClubCommand } from "../dto/clubs.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type {
  ClubMediaStorageService,
  PromotedPublicClubMedia,
} from "../uploads/club-media-storage.service";
import { toClubDetailView } from "./create-club.use-case";

export class UpdateClubUseCase {
  constructor(
    private readonly clubRepository: Pick<
      IClubRepository,
      "assertActiveManagerOfActiveClub" | "updateClubOperationalFields"
    >,
    private readonly clubMediaStorageService: Pick<
      ClubMediaStorageService,
      "promoteClubMedia" | "cleanupReplacedClubMedia"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: UpdateClubCommand): Promise<ClubDetailView> {
    await this.clubRepository.assertActiveManagerOfActiveClub(
      command.clubId,
      command.userId,
    );

    let promotedLogo: PromotedPublicClubMedia | null = null;
    let promotedCover: PromotedPublicClubMedia | null = null;

    try {
      if (command.logoKey && command.logoUploadToken) {
        promotedLogo = await this.clubMediaStorageService.promoteClubMedia({
          userId: command.userId,
          purpose: "CLUB_LOGO",
          objectKey: command.logoKey,
          uploadToken: command.logoUploadToken,
          clubId: command.clubId,
        });
      }

      if (command.coverImageKey && command.coverImageUploadToken) {
        promotedCover = await this.clubMediaStorageService.promoteClubMedia({
          userId: command.userId,
          purpose: "CLUB_COVER_IMAGE",
          objectKey: command.coverImageKey,
          uploadToken: command.coverImageUploadToken,
          clubId: command.clubId,
        });
      }

      const nextLogoUrl = promotedLogo
        ? promotedLogo.objectKey
        : command.logoKey === null
          ? null
          : undefined;
      const nextCoverImageUrl = promotedCover
        ? promotedCover.objectKey
        : command.coverImageKey === null
          ? null
          : undefined;

      const updated = await this.clubRepository.updateClubOperationalFields({
        clubId: command.clubId,
        userId: command.userId,
        ...(command.description !== undefined
          ? { description: command.description }
          : {}),
        ...(command.location !== undefined
          ? { location: command.location }
          : {}),
        ...(command.contactEmail !== undefined
          ? { contactEmail: command.contactEmail }
          : {}),
        ...(command.contactPhone !== undefined
          ? { contactPhone: command.contactPhone }
          : {}),
        ...(nextLogoUrl !== undefined ? { logoUrl: nextLogoUrl } : {}),
        ...(nextCoverImageUrl !== undefined
          ? { coverImageUrl: nextCoverImageUrl }
          : {}),
      });

      const postCommitCleanups: Promise<void>[] = [];
      if (promotedLogo) {
        postCommitCleanups.push(promotedLogo.cleanupStaging());
      }
      if (promotedCover) {
        postCommitCleanups.push(promotedCover.cleanupStaging());
      }
      if (nextLogoUrl !== undefined) {
        postCommitCleanups.push(
          this.clubMediaStorageService.cleanupReplacedClubMedia(
            "CLUB_LOGO",
            updated.previousLogoUrl,
            command.userId,
            nextLogoUrl ?? undefined,
          ),
        );
      }
      if (nextCoverImageUrl !== undefined) {
        postCommitCleanups.push(
          this.clubMediaStorageService.cleanupReplacedClubMedia(
            "CLUB_COVER_IMAGE",
            updated.previousCoverImageUrl,
            command.userId,
            nextCoverImageUrl ?? undefined,
          ),
        );
      }
      await Promise.allSettled(postCommitCleanups);

      this.logger.info("Club profile updated by active manager", {
        clubId: command.clubId,
        userId: command.userId,
      });

      return toClubDetailView(updated.detail, this.fileStorageService);
    } catch (error) {
      await Promise.allSettled([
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
