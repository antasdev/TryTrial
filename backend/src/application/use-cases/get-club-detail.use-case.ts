import { ResourceNotFoundException } from "../../domain/exceptions/domain.exception";
import type { IClubRepository } from "../../domain/repositories/club.repository.interface";
import type { ClubDetailView } from "../dto/clubs.dto";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import { toClubDetailView } from "./create-club.use-case";

export class GetClubDetailUseCase {
  constructor(
    private readonly clubRepository: Pick<
      IClubRepository,
      "findClubDetailById"
    >,
    private readonly fileStorageService: Pick<
      IFileStorageService,
      "resolvePublicUrl"
    >,
  ) {}

  async execute(clubId: string): Promise<ClubDetailView> {
    const detail = await this.clubRepository.findClubDetailById(clubId);
    if (!detail) {
      throw new ResourceNotFoundException("Club was not found.");
    }

    return toClubDetailView(detail, this.fileStorageService);
  }
}
