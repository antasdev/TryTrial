import type { SkillCatalogItem } from "../../domain/entities/player-profile.entity";
import { DomainException } from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves the seeded football skill catalog from PostgreSQL.
 */
export class ListSkillsUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(): Promise<SkillCatalogItem[]> {
    try {
      return await this.playerProfileRepository.listSkillsCatalog();
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to list skill catalog from PostgreSQL", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
