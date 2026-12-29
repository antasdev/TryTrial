import type { PositionCatalogItem } from "../../domain/entities/player-profile.entity";
import { DomainException } from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";

/**
 * Retrieves the seeded playing position catalog from PostgreSQL.
 */
export class ListPositionsUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(): Promise<PositionCatalogItem[]> {
    try {
      return await this.playerProfileRepository.listPositionsCatalog();
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to list position catalog from PostgreSQL", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }
  }
}
