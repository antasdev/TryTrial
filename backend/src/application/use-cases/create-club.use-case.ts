import type { ClubDetailRecord } from "../../domain/entities/club.entity";
import type { IClubRepository } from "../../domain/repositories/club.repository.interface";
import type {
  ClubDetailView,
  CreateClubCommand,
  CreateClubResult,
} from "../dto/clubs.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type {
  ClubMediaStorageService,
  PromotedPublicClubMedia,
} from "../uploads/club-media-storage.service";

export function toClubDetailView(
  detail: ClubDetailRecord,
  fileStorageService: Pick<IFileStorageService, "resolvePublicUrl">,
): ClubDetailView {
  return {
    id: detail.id,
    name: detail.name,
    description: detail.description,
    logoUrl: detail.logoUrl
      ? fileStorageService.resolvePublicUrl(detail.logoUrl)
      : null,
    coverImageUrl: detail.coverImageUrl
      ? fileStorageService.resolvePublicUrl(detail.coverImageUrl)
      : null,
    location: detail.location,
    district: detail.district,
    contactEmail: detail.contactEmail,
    contactPhone: detail.contactPhone,
    status: detail.status,
    activeMemberCount: detail.activeMemberCount,
    manager: detail.manager
      ? {
          userId: detail.manager.userId,
          userName: detail.manager.userName,
          displayName: detail.manager.displayName,
          profileImageUrl: detail.manager.profileImageUrl
            ? fileStorageService.resolvePublicUrl(detail.manager.profileImageUrl)
            : null,
        }
      : null,
    createdAt: detail.createdAt.toISOString(),
    updatedAt: detail.updatedAt.toISOString(),
  };
}

export class CreateClubUseCase {
  constructor(
    private readonly clubRepository: Pick<
      IClubRepository,
      "assertCanCreateClub" | "createClubAtomic" | "findClubDetailById"
    >,
    private readonly clubMediaStorageService: Pick<
      ClubMediaStorageService,
      "promoteClubMedia"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: CreateClubCommand): Promise<CreateClubResult> {
    await this.clubRepository.assertCanCreateClub(
      command.userId,
      command.applicationId,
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
        });
      }

      if (command.coverImageKey && command.coverImageUploadToken) {
        promotedCover = await this.clubMediaStorageService.promoteClubMedia({
          userId: command.userId,
          purpose: "CLUB_COVER_IMAGE",
          objectKey: command.coverImageKey,
          uploadToken: command.coverImageUploadToken,
        });
      }

      const created = await this.clubRepository.createClubAtomic({
        userId: command.userId,
        applicationId: command.applicationId,
        name: command.name,
        description: command.description ?? null,
        logoUrl: promotedLogo?.objectKey ?? null,
        coverImageUrl: promotedCover?.objectKey ?? null,
        location: command.location,
        district: command.district,
        contactEmail: command.contactEmail ?? null,
        contactPhone: command.contactPhone ?? null,
      });

      await Promise.allSettled([
        ...(promotedLogo ? [promotedLogo.cleanupStaging()] : []),
        ...(promotedCover ? [promotedCover.cleanupStaging()] : []),
      ]);

      const detail = await this.clubRepository.findClubDetailById(
        created.club.id,
      );

      this.logger.info("Club created from approved manager application", {
        clubId: created.club.id,
        applicationId: command.applicationId,
        userId: command.userId,
        district: created.club.district,
      });

      const clubView: ClubDetailView = detail
        ? toClubDetailView(detail, this.fileStorageService)
        : {
            id: created.club.id,
            name: created.club.name,
            description: created.club.description,
            logoUrl: created.club.logoUrl
              ? this.fileStorageService.resolvePublicUrl(created.club.logoUrl)
              : null,
            coverImageUrl: created.club.coverImageUrl
              ? this.fileStorageService.resolvePublicUrl(
                  created.club.coverImageUrl,
                )
              : null,
            location: created.club.location,
            district: created.club.district,
            contactEmail: created.club.contactEmail,
            contactPhone: created.club.contactPhone,
            status: created.club.status,
            activeMemberCount: 1,
            manager: {
              userId: command.userId,
              userName: null,
              displayName: null,
              profileImageUrl: null,
            },
            createdAt: created.club.createdAt.toISOString(),
            updatedAt: created.club.updatedAt.toISOString(),
          };

      return {
        club: clubView,
        membership: {
          id: created.membership.id,
          clubId: created.membership.clubId,
          userId: created.membership.userId,
          role: created.membership.role,
          status: created.membership.status,
          joinedAt: created.membership.joinedAt.toISOString(),
        },
      };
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
