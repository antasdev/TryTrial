import type { PlayerDiscoverySummaryEntity } from "../../domain/entities/player-profile.entity";
import {
  AccessTokenUnauthorizedException,
  DomainException,
  PlayerProfileValidationException,
} from "../../domain/exceptions/domain.exception";
import {
  assertValidExperienceRange,
  assertValidKeralaDistrict,
} from "../../domain/policies/player-profile.policy";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type {
  DiscoverPlayersCommand,
  PlayerDiscoveryPaginationMeta,
} from "../dto/player-profile.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export interface DiscoverPlayersUseCaseResult {
  items: PlayerDiscoverySummaryEntity[];
  pagination: PlayerDiscoveryPaginationMeta;
}

/**
 * Searches and filters discoverable football players in PostgreSQL while
 * enforcing account eligibility and bidirectional UserBlock exclusion.
 */
export class DiscoverPlayersUseCase {
  constructor(
    private readonly playerProfileRepository: IPlayerProfileRepository,
    private readonly logger: IAppLogger,
  ) {}

  async execute(
    command: DiscoverPlayersCommand,
  ): Promise<DiscoverPlayersUseCaseResult> {
    const requesterUserId =
      typeof command.requesterUserId === "string"
        ? command.requesterUserId.trim()
        : "";
    if (!requesterUserId) {
      throw new AccessTokenUnauthorizedException();
    }

    let normalizedQuery: string | undefined;
    if (command.q !== undefined) {
      const trimmed = command.q.trim();
      if (trimmed.length === 0) {
        throw new PlayerProfileValidationException(
          "Search query must not be empty.",
          "q",
        );
      }
      normalizedQuery = trimmed;
    }

    assertValidKeralaDistrict(command.district);
    assertValidExperienceRange(command.minExperience, command.maxExperience);

    const page =
      typeof command.page === "number" &&
      Number.isInteger(command.page) &&
      command.page >= 1
        ? command.page
        : DEFAULT_PAGE;
    const limit =
      typeof command.limit === "number" &&
      Number.isInteger(command.limit) &&
      command.limit >= 1
        ? Math.min(command.limit, MAX_LIMIT)
        : DEFAULT_LIMIT;

    const positionIds =
      command.positions && command.positions.length > 0
        ? Array.from(new Set(command.positions.map((id) => id.trim())))
        : undefined;
    const skillIds =
      command.skills && command.skills.length > 0
        ? Array.from(new Set(command.skills.map((id) => id.trim())))
        : undefined;

    let result: { items: PlayerDiscoverySummaryEntity[]; totalItems: number };
    try {
      result = await this.playerProfileRepository.discoverPlayers({
        requesterUserId,
        ...(normalizedQuery !== undefined ? { q: normalizedQuery } : {}),
        ...(positionIds !== undefined ? { positionIds } : {}),
        ...(skillIds !== undefined ? { skillIds } : {}),
        ...(command.minExperience !== undefined
          ? { minExperience: command.minExperience }
          : {}),
        ...(command.maxExperience !== undefined
          ? { maxExperience: command.maxExperience }
          : {}),
        ...(command.district !== undefined
          ? { district: command.district }
          : {}),
        ...(command.clubId !== undefined
          ? { clubId: command.clubId.trim() }
          : {}),
        page,
        limit,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        this.logger.error("Failed to discover players in PostgreSQL", {
          requesterUserId,
          page,
          limit,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      throw error;
    }

    const totalPages =
      result.totalItems === 0 ? 0 : Math.ceil(result.totalItems / limit);

    return {
      items: result.items,
      pagination: {
        page,
        limit,
        totalItems: result.totalItems,
        totalPages,
        hasNextPage: totalPages > 0 && page < totalPages,
        hasPreviousPage: page > 1 && totalPages > 0,
      },
    };
  }
}
