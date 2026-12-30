import type { IClubRepository } from "../../domain/repositories/club.repository.interface";
import type { DiscoverClubsQuery, DiscoverClubsResult } from "../dto/clubs.dto";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";

export class DiscoverClubsUseCase {
  constructor(
    private readonly clubRepository: Pick<IClubRepository, "listActiveClubs">,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(query: DiscoverClubsQuery): Promise<DiscoverClubsResult> {
    const result = await this.clubRepository.listActiveClubs(query);

    return {
      items: result.items.map((club) => ({
        id: club.id,
        name: club.name,
        description: club.description,
        logoUrl: club.logoUrl
          ? this.fileStorageService.resolvePublicUrl(club.logoUrl)
          : null,
        coverImageUrl: club.coverImageUrl
          ? this.fileStorageService.resolvePublicUrl(club.coverImageUrl)
          : null,
        location: club.location,
        district: club.district,
        status: club.status,
        activeMemberCount: club.activeMemberCount,
        createdAt: club.createdAt.toISOString(),
      })),
      pagination: result.pagination,
    };
  }
}
