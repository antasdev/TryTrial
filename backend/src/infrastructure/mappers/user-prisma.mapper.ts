import {
  AccountStatus as PrismaAccountStatus,
  ClubMembershipRole as PrismaClubMembershipRole,
  User as PrismaUserModel,
  UserProfile as PrismaUserProfileModel,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import {
  ActiveClubMembershipSummary,
  UserEntity,
  UserProfileEntity,
} from "../../domain/entities/user.entity";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { GoogleAuthUserRecord } from "../../domain/repositories/google-auth.repository.interface";
import {
  CreatedPendingUser,
  LoginUserRecord,
  SessionUserRecord,
  VerificationUserRecord,
} from "../../domain/repositories/user.repository.interface";

export interface PrismaActiveClubMembershipRow {
  id: string;
  clubId: string;
  role: PrismaClubMembershipRole;
  joinedAt: Date;
  club: {
    name: string;
  };
}

export type PrismaUserWithOptionalProfile = PrismaUserModel & {
  profile?: PrismaUserProfileModel | null;
  playerProfile?: { id: string } | null;
  clubMemberships?: PrismaActiveClubMembershipRow[];
};

export interface PrismaCreatedPendingUserRecord {
  id: string;
  email: string;
  role: PrismaUserRole;
  status: PrismaAccountStatus;
  profile: {
    userName: string;
    displayName: string;
  } | null;
  playerProfile?: { id: string } | null;
  clubMemberships?: PrismaActiveClubMembershipRow[];
}

export interface PrismaVerificationUserRecord {
  id: string;
  email: string;
  status: PrismaAccountStatus;
  emailVerifiedAt: Date | null;
  profile?: {
    displayName: string;
  } | null;
}

export interface PrismaSessionUserRecord {
  id: string;
  email: string;
  role: PrismaUserRole;
  status: PrismaAccountStatus;
  emailVerifiedAt: Date | null;
}

export interface PrismaLoginUserRecord {
  id: string;
  email: string;
  passwordHash: string | null;
  role: PrismaUserRole;
  status: PrismaAccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
  profile: {
    userName: string;
    displayName: string;
  } | null;
  playerProfile?: { id: string } | null;
  clubMemberships?: PrismaActiveClubMembershipRow[];
}

export interface PrismaGoogleAuthUserRecord {
  id: string;
  email: string;
  role: PrismaUserRole;
  status: PrismaAccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
  profile: {
    userName: string;
    displayName: string;
  } | null;
  externalAuthIdentities?: Array<{
    providerUserId: string;
  }>;
}

/**
 * Translates Prisma persistence models and enums into clean domain entities
 * and purpose-built application repository projections without exposing
 * Prisma types or sensitive persistence fields on domain entities.
 */
export class UserPrismaMapper {
  static toEntity(prismaUser: PrismaUserWithOptionalProfile): UserEntity {
    const entity: UserEntity = {
      id: prismaUser.id,
      email: prismaUser.email,
      role: UserPrismaMapper.toRole(prismaUser.role),
      status: UserPrismaMapper.toAccountStatus(prismaUser.status),
      emailVerifiedAt: prismaUser.emailVerifiedAt,
      blockedAt: prismaUser.blockedAt,
      erasureRequestedAt: prismaUser.erasureRequestedAt,
      erasureScheduledAt: prismaUser.erasureScheduledAt,
      erasureCancelledAt: prismaUser.erasureCancelledAt,
      erasureCompletedAt: prismaUser.erasureCompletedAt,
      createdAt: prismaUser.createdAt,
      updatedAt: prismaUser.updatedAt,
    };

    if (prismaUser.profile !== undefined) {
      entity.profile =
        prismaUser.profile !== null
          ? UserPrismaMapper.toProfileEntity(prismaUser.profile)
          : null;
    }

    if (prismaUser.playerProfile !== undefined) {
      entity.hasPlayerProfile = prismaUser.playerProfile !== null;
    }

    if (prismaUser.clubMemberships !== undefined) {
      entity.activeClubMembership = UserPrismaMapper.toActiveClubMembership(
        prismaUser.clubMemberships,
      );
    }

    return entity;
  }

  static toActiveClubMembership(
    memberships?: PrismaActiveClubMembershipRow[],
  ): ActiveClubMembershipSummary | null {
    const active = memberships?.[0];
    if (!active) {
      return null;
    }

    return {
      membershipId: active.id,
      clubId: active.clubId,
      clubName: active.club.name,
      role:
        active.role === PrismaClubMembershipRole.MANAGER
          ? ClubMembershipRole.MANAGER
          : ClubMembershipRole.PLAYER,
      joinedAt: active.joinedAt,
    };
  }

  static toProfileEntity(
    prismaProfile: PrismaUserProfileModel,
  ): UserProfileEntity {
    return {
      id: prismaProfile.id,
      userId: prismaProfile.userId,
      userName: prismaProfile.userName,
      displayName: prismaProfile.displayName,
      phoneNo: prismaProfile.phoneNo,
      dateOfBirth: prismaProfile.dateOfBirth,
      profileImage: prismaProfile.profileImage,
      bio: prismaProfile.bio,
      location: prismaProfile.location,
      showOnlineStatus: prismaProfile.showOnlineStatus,
      lastSeenAt: prismaProfile.lastSeenAt,
      createdAt: prismaProfile.createdAt,
      updatedAt: prismaProfile.updatedAt,
    };
  }

  static toRole(role: PrismaUserRole): UserRole {
    return role === PrismaUserRole.ADMIN ? UserRole.ADMIN : UserRole.USER;
  }

  static toAccountStatus(status: PrismaAccountStatus): AccountStatus {
    switch (status) {
      case PrismaAccountStatus.ACTIVE:
        return AccountStatus.ACTIVE;
      case PrismaAccountStatus.INACTIVE:
        return AccountStatus.INACTIVE;
      case PrismaAccountStatus.BLOCKED:
        return AccountStatus.BLOCKED;
      case PrismaAccountStatus.PENDING_VERIFICATION:
        return AccountStatus.PENDING_VERIFICATION;
    }
  }

  static toCreatedPendingUser(
    record: PrismaCreatedPendingUserRecord,
    fallback: { userName: string; displayName: string },
  ): CreatedPendingUser {
    return {
      userId: record.id,
      email: record.email,
      role: UserPrismaMapper.toRole(record.role),
      status: UserPrismaMapper.toAccountStatus(record.status),
      userName: record.profile?.userName ?? fallback.userName,
      displayName: record.profile?.displayName ?? fallback.displayName,
    };
  }

  static toVerificationUserRecord(
    record: PrismaVerificationUserRecord,
  ): VerificationUserRecord {
    return {
      userId: record.id,
      email: record.email,
      ...(record.profile?.displayName !== undefined
        ? { displayName: record.profile.displayName }
        : {}),
      status: UserPrismaMapper.toAccountStatus(record.status),
      emailVerifiedAt: record.emailVerifiedAt,
    };
  }

  static toLoginUserRecord(
    record: PrismaLoginUserRecord,
  ): LoginUserRecord | null {
    if (!record.profile) {
      return null;
    }

    return {
      userId: record.id,
      email: record.email,
      passwordHash: record.passwordHash,
      role: UserPrismaMapper.toRole(record.role),
      status: UserPrismaMapper.toAccountStatus(record.status),
      emailVerifiedAt: record.emailVerifiedAt,
      erasureRequestedAt: record.erasureRequestedAt,
      erasureScheduledAt: record.erasureScheduledAt,
      erasureCompletedAt: record.erasureCompletedAt,
      userName: record.profile.userName,
      displayName: record.profile.displayName,
      ...(record.playerProfile !== undefined
        ? { hasPlayerProfile: record.playerProfile !== null }
        : {}),
      ...(record.clubMemberships !== undefined
        ? {
            activeClubMembership: UserPrismaMapper.toActiveClubMembership(
              record.clubMemberships,
            ),
          }
        : {}),
    };
  }

  static toSessionUserRecord(
    record: PrismaSessionUserRecord,
  ): SessionUserRecord {
    return {
      userId: record.id,
      email: record.email,
      role: UserPrismaMapper.toRole(record.role),
      status: UserPrismaMapper.toAccountStatus(record.status),
      emailVerifiedAt: record.emailVerifiedAt,
    };
  }

  static toGoogleAuthUserRecord(
    record: PrismaGoogleAuthUserRecord,
    linkedProviderUserIdOverride?: string | null,
  ): GoogleAuthUserRecord | null {
    if (!record.profile) {
      return null;
    }

    const linkedProviderUserId =
      linkedProviderUserIdOverride !== undefined
        ? linkedProviderUserIdOverride
        : (record.externalAuthIdentities?.[0]?.providerUserId ?? null);

    return {
      userId: record.id,
      email: record.email,
      role: UserPrismaMapper.toRole(record.role),
      status: UserPrismaMapper.toAccountStatus(record.status),
      emailVerifiedAt: record.emailVerifiedAt,
      erasureRequestedAt: record.erasureRequestedAt,
      erasureScheduledAt: record.erasureScheduledAt,
      erasureCompletedAt: record.erasureCompletedAt,
      userName: record.profile.userName,
      displayName: record.profile.displayName,
      linkedProviderUserId,
    };
  }
}
