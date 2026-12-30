import {
  ClubMembershipRole as PrismaClubMembershipRole,
  KeralaDistrict as PrismaKeralaDistrict,
} from "../../../generated/prisma/client";
import type {
  PlayerCurrentClubSummary,
  PlayerDiscoverySummaryEntity,
  PlayerPositionEntity,
  PlayerProfileEntity,
  PlayerSkillEntity,
  PublicPlayerProfileEntity,
} from "../../domain/entities/player-profile.entity";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";

export interface PrismaPlayerCurrentClubMembershipRow {
  clubId: string;
  role: PrismaClubMembershipRole;
  joinedAt: Date;
  club: {
    name: string;
  };
}

export interface PrismaPlayerPositionProjection {
  id: string;
  positionId: string;
  isPrimary: boolean;
  position: {
    name: string;
    code: string;
  };
}

export interface PrismaPlayerSkillProjection {
  id: string;
  skillId: string;
  skill: {
    name: string;
  };
}

export interface PrismaPlayerProfileProjection {
  id: string;
  userId: string;
  experienceYears: number | null;
  district: PrismaKeralaDistrict | null;
  isDiscoverable: boolean;
  createdAt: Date;
  updatedAt: Date;
  positions: PrismaPlayerPositionProjection[];
  skills: PrismaPlayerSkillProjection[];
  user?: {
    clubMemberships?: PrismaPlayerCurrentClubMembershipRow[];
  };
}

export interface PrismaPublicPlayerProfileProjection {
  userId: string;
  experienceYears: number | null;
  district: PrismaKeralaDistrict | null;
  isDiscoverable: boolean;
  createdAt: Date;
  updatedAt: Date;
  positions: PrismaPlayerPositionProjection[];
  skills: PrismaPlayerSkillProjection[];
  user: {
    profile: {
      userName: string;
      displayName: string;
      profileImage: string | null;
      bio: string | null;
      location: string | null;
    } | null;
    clubMemberships?: PrismaPlayerCurrentClubMembershipRow[];
  };
}

export interface PrismaPlayerDiscoveryProjection {
  userId: string;
  experienceYears: number | null;
  district: PrismaKeralaDistrict | null;
  positions: PrismaPlayerPositionProjection[];
  skills: PrismaPlayerSkillProjection[];
  user: {
    profile: {
      userName: string;
      displayName: string;
      profileImage: string | null;
      location: string | null;
    } | null;
    clubMemberships?: PrismaPlayerCurrentClubMembershipRow[];
  };
}

const DISTRICT_TO_DOMAIN: Record<PrismaKeralaDistrict, KeralaDistrict> = {
  [PrismaKeralaDistrict.Kasaragod]: KeralaDistrict.Kasaragod,
  [PrismaKeralaDistrict.Kannur]: KeralaDistrict.Kannur,
  [PrismaKeralaDistrict.Wayanad]: KeralaDistrict.Wayanad,
  [PrismaKeralaDistrict.Kozhikode]: KeralaDistrict.Kozhikode,
  [PrismaKeralaDistrict.Malappuram]: KeralaDistrict.Malappuram,
  [PrismaKeralaDistrict.Palakkad]: KeralaDistrict.Palakkad,
  [PrismaKeralaDistrict.Thrissur]: KeralaDistrict.Thrissur,
  [PrismaKeralaDistrict.Ernakulam]: KeralaDistrict.Ernakulam,
  [PrismaKeralaDistrict.Idukki]: KeralaDistrict.Idukki,
  [PrismaKeralaDistrict.Kottayam]: KeralaDistrict.Kottayam,
  [PrismaKeralaDistrict.Alappuzha]: KeralaDistrict.Alappuzha,
  [PrismaKeralaDistrict.Pathanamthitta]: KeralaDistrict.Pathanamthitta,
  [PrismaKeralaDistrict.Kollam]: KeralaDistrict.Kollam,
  [PrismaKeralaDistrict.Thiruvananthapuram]: KeralaDistrict.Thiruvananthapuram,
};

const DISTRICT_TO_PRISMA: Record<KeralaDistrict, PrismaKeralaDistrict> = {
  [KeralaDistrict.Kasaragod]: PrismaKeralaDistrict.Kasaragod,
  [KeralaDistrict.Kannur]: PrismaKeralaDistrict.Kannur,
  [KeralaDistrict.Wayanad]: PrismaKeralaDistrict.Wayanad,
  [KeralaDistrict.Kozhikode]: PrismaKeralaDistrict.Kozhikode,
  [KeralaDistrict.Malappuram]: PrismaKeralaDistrict.Malappuram,
  [KeralaDistrict.Palakkad]: PrismaKeralaDistrict.Palakkad,
  [KeralaDistrict.Thrissur]: PrismaKeralaDistrict.Thrissur,
  [KeralaDistrict.Ernakulam]: PrismaKeralaDistrict.Ernakulam,
  [KeralaDistrict.Idukki]: PrismaKeralaDistrict.Idukki,
  [KeralaDistrict.Kottayam]: PrismaKeralaDistrict.Kottayam,
  [KeralaDistrict.Alappuzha]: PrismaKeralaDistrict.Alappuzha,
  [KeralaDistrict.Pathanamthitta]: PrismaKeralaDistrict.Pathanamthitta,
  [KeralaDistrict.Kollam]: PrismaKeralaDistrict.Kollam,
  [KeralaDistrict.Thiruvananthapuram]: PrismaKeralaDistrict.Thiruvananthapuram,
};

export class PlayerProfilePrismaMapper {
  static toDomainDistrict(
    district: PrismaKeralaDistrict | null,
  ): KeralaDistrict | null {
    return district ? DISTRICT_TO_DOMAIN[district] : null;
  }

  static toPrismaDistrict(
    district: KeralaDistrict | null,
  ): PrismaKeralaDistrict | null {
    return district ? DISTRICT_TO_PRISMA[district] : null;
  }

  static toPositionEntity(
    record: PrismaPlayerPositionProjection,
  ): PlayerPositionEntity {
    return {
      id: record.id,
      positionId: record.positionId,
      name: record.position.name,
      code: record.position.code,
      isPrimary: record.isPrimary,
    };
  }

  static toSkillEntity(record: PrismaPlayerSkillProjection): PlayerSkillEntity {
    return {
      id: record.id,
      skillId: record.skillId,
      name: record.skill.name,
    };
  }

  static toCurrentClub(
    memberships?: PrismaPlayerCurrentClubMembershipRow[],
  ): PlayerCurrentClubSummary | null {
    const active = memberships?.[0];
    if (!active) {
      return null;
    }

    return {
      clubId: active.clubId,
      clubName: active.club.name,
      role:
        active.role === PrismaClubMembershipRole.MANAGER
          ? ClubMembershipRole.MANAGER
          : ClubMembershipRole.PLAYER,
      joinedAt: active.joinedAt,
    };
  }

  static toDomainProfile(
    record: PrismaPlayerProfileProjection,
  ): PlayerProfileEntity {
    return {
      id: record.id,
      userId: record.userId,
      experienceYears: record.experienceYears,
      district: PlayerProfilePrismaMapper.toDomainDistrict(record.district),
      isDiscoverable: record.isDiscoverable,
      positions: record.positions.map((pos) =>
        PlayerProfilePrismaMapper.toPositionEntity(pos),
      ),
      skills: record.skills.map((skill) =>
        PlayerProfilePrismaMapper.toSkillEntity(skill),
      ),
      currentClub: PlayerProfilePrismaMapper.toCurrentClub(
        record.user?.clubMemberships,
      ),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  static toPublicPlayerProfile(
    record: PrismaPublicPlayerProfileProjection,
  ): PublicPlayerProfileEntity {
    return {
      userId: record.userId,
      userName: record.user.profile?.userName ?? null,
      displayName: record.user.profile?.displayName ?? null,
      profileImage: record.user.profile?.profileImage ?? null,
      bio: record.user.profile?.bio ?? null,
      location: record.user.profile?.location ?? null,
      experienceYears: record.experienceYears,
      district: PlayerProfilePrismaMapper.toDomainDistrict(record.district),
      positions: record.positions.map((pos) =>
        PlayerProfilePrismaMapper.toPositionEntity(pos),
      ),
      skills: record.skills.map((skill) =>
        PlayerProfilePrismaMapper.toSkillEntity(skill),
      ),
      currentClub: PlayerProfilePrismaMapper.toCurrentClub(
        record.user.clubMemberships,
      ),
      isDiscoverable: record.isDiscoverable,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  static toDiscoverySummary(
    record: PrismaPlayerDiscoveryProjection,
  ): PlayerDiscoverySummaryEntity {
    return {
      userId: record.userId,
      userName: record.user.profile?.userName ?? null,
      displayName: record.user.profile?.displayName ?? null,
      profileImage: record.user.profile?.profileImage ?? null,
      location: record.user.profile?.location ?? null,
      experienceYears: record.experienceYears,
      district: PlayerProfilePrismaMapper.toDomainDistrict(record.district),
      positions: record.positions.map((pos) =>
        PlayerProfilePrismaMapper.toPositionEntity(pos),
      ),
      skills: record.skills.map((skill) =>
        PlayerProfilePrismaMapper.toSkillEntity(skill),
      ),
      currentClub: PlayerProfilePrismaMapper.toCurrentClub(
        record.user.clubMemberships,
      ),
    };
  }
}
