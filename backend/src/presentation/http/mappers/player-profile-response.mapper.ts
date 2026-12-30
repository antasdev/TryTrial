import { resolvePublicMediaUrl } from "../../../application/uploads/upload-policy";
import type {
  PlayerCurrentClubSummary,
  PlayerDiscoverySummaryEntity,
  PlayerPositionEntity,
  PlayerProfileEntity,
  PlayerSkillEntity,
  PositionCatalogItem,
  PublicPlayerProfileEntity,
  SkillCatalogItem,
} from "../../../domain/entities/player-profile.entity";
import type {
  PlayerCurrentClubResponseDto,
  PlayerDiscoveryItemResponseDto,
  PlayerPositionResponseDto,
  PlayerProfileResponseDto,
  PlayerSkillResponseDto,
  PositionCatalogResponseDto,
  PublicPlayerProfileResponseDto,
  SkillCatalogResponseDto,
} from "../dto/player-profile-dtos";

export class PlayerProfileResponseMapper {
  static toPositionResponse(
    entity: PlayerPositionEntity,
  ): PlayerPositionResponseDto {
    return {
      id: entity.id,
      positionId: entity.positionId,
      name: entity.name,
      code: entity.code,
      isPrimary: entity.isPrimary,
    };
  }

  static toSkillResponse(entity: PlayerSkillEntity): PlayerSkillResponseDto {
    return {
      id: entity.id,
      skillId: entity.skillId,
      name: entity.name,
    };
  }

  static toCurrentClubResponse(
    currentClub?: PlayerCurrentClubSummary | null,
  ): PlayerCurrentClubResponseDto | null {
    if (!currentClub) {
      return null;
    }

    return {
      clubId: currentClub.clubId,
      clubName: currentClub.clubName,
      role: currentClub.role,
      joinedAt: currentClub.joinedAt.toISOString(),
    };
  }

  static toProfileResponse(
    entity: PlayerProfileEntity,
  ): PlayerProfileResponseDto {
    return {
      id: entity.id,
      experienceYears: entity.experienceYears,
      district: entity.district,
      isDiscoverable: entity.isDiscoverable,
      positions: entity.positions.map((pos) =>
        PlayerProfileResponseMapper.toPositionResponse(pos),
      ),
      skills: entity.skills.map((skill) =>
        PlayerProfileResponseMapper.toSkillResponse(skill),
      ),
      currentClub: PlayerProfileResponseMapper.toCurrentClubResponse(
        entity.currentClub,
      ),
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  static toPositionCatalogResponse(
    item: PositionCatalogItem,
  ): PositionCatalogResponseDto {
    return {
      id: item.id,
      name: item.name,
      code: item.code,
    };
  }

  static toSkillCatalogResponse(
    item: SkillCatalogItem,
  ): SkillCatalogResponseDto {
    return {
      id: item.id,
      name: item.name,
    };
  }

  static toPublicPlayerProfileResponse(
    entity: PublicPlayerProfileEntity,
    storagePublicBaseUrl?: string | null,
  ): PublicPlayerProfileResponseDto {
    return {
      userId: entity.userId,
      userName: entity.userName,
      displayName: entity.displayName,
      profileImage: resolvePublicMediaUrl(
        entity.profileImage,
        storagePublicBaseUrl,
      ),
      bio: entity.bio,
      location: entity.location,
      experienceYears: entity.experienceYears,
      district: entity.district,
      positions: entity.positions.map((pos) =>
        PlayerProfileResponseMapper.toPositionResponse(pos),
      ),
      skills: entity.skills.map((skill) =>
        PlayerProfileResponseMapper.toSkillResponse(skill),
      ),
      currentClub: PlayerProfileResponseMapper.toCurrentClubResponse(
        entity.currentClub,
      ),
      isDiscoverable: entity.isDiscoverable,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  static toDiscoveryItemResponse(
    entity: PlayerDiscoverySummaryEntity,
    storagePublicBaseUrl?: string | null,
  ): PlayerDiscoveryItemResponseDto {
    return {
      userId: entity.userId,
      userName: entity.userName,
      displayName: entity.displayName,
      profileImage: resolvePublicMediaUrl(
        entity.profileImage,
        storagePublicBaseUrl,
      ),
      location: entity.location,
      experienceYears: entity.experienceYears,
      district: entity.district,
      positions: entity.positions.map((pos) =>
        PlayerProfileResponseMapper.toPositionResponse(pos),
      ),
      skills: entity.skills.map((skill) =>
        PlayerProfileResponseMapper.toSkillResponse(skill),
      ),
      currentClub: PlayerProfileResponseMapper.toCurrentClubResponse(
        entity.currentClub,
      ),
    };
  }
}
