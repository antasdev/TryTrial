import { resolvePublicMediaUrl } from "../../../application/uploads/upload-policy";
import type {
  UserEntity,
  UserProfileEntity,
} from "../../../domain/entities/user.entity";
import type { PublicUserProfileRecord } from "../../../domain/repositories/user.repository.interface";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../../domain/enums/club-membership-role.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import type { OwnUserProfileResponseDto } from "../dto/own-user-profile-response.dto";

export type { OwnUserProfileResponseDto };

function formatDateOnly(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface UserProfileResponseDto {
  id: string;
  userName: string;
  displayName: string;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: string | null;
}

export interface UserResponseDto {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  createdAt: string;
  profile: UserProfileResponseDto | null;
}

export interface CurrentUserProfileResponseDto {
  userName: string;
  displayName: string;
  profileImageUrl: string | null;
  location: string | null;
  showOnlineStatus: boolean;
}

export interface ActiveClubMembershipResponseDto {
  membershipId: string;
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: string;
}

export interface CurrentUserResponseDto {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  profile: CurrentUserProfileResponseDto | null;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipResponseDto | null;
}


export class UserResponseMapper {
  static toResponse(entity: UserEntity): UserResponseDto {
    return {
      id: entity.id,
      email: entity.email,
      role: entity.role,
      status: entity.status,
      emailVerifiedAt: entity.emailVerifiedAt
        ? entity.emailVerifiedAt.toISOString()
        : null,
      createdAt: entity.createdAt.toISOString(),
      profile: entity.profile
        ? UserResponseMapper.toProfileResponse(entity.profile)
        : null,
    };
  }

  static toCurrentUserResponse(
    entity: UserEntity,
    storagePublicBaseUrl?: string | null,
  ): CurrentUserResponseDto {
    return {
      id: entity.id,
      email: entity.email,
      role: entity.role,
      status: entity.status,
      emailVerifiedAt: entity.emailVerifiedAt
        ? entity.emailVerifiedAt.toISOString()
        : null,
      profile: entity.profile
        ? {
            userName: entity.profile.userName,
            displayName: entity.profile.displayName,
            profileImageUrl: resolvePublicMediaUrl(
              entity.profile.profileImage,
              storagePublicBaseUrl,
            ),
            location: entity.profile.location,
            showOnlineStatus: entity.profile.showOnlineStatus,
          }
        : null,
      hasPlayerProfile: Boolean(entity.hasPlayerProfile),
      activeClubMembership: entity.activeClubMembership
        ? {
            membershipId: entity.activeClubMembership.membershipId,
            clubId: entity.activeClubMembership.clubId,
            clubName: entity.activeClubMembership.clubName,
            role: entity.activeClubMembership.role,
            joinedAt: entity.activeClubMembership.joinedAt.toISOString(),
          }
        : null,
    };
  }

  static toProfileResponse(
    profile: UserProfileEntity | PublicUserProfileRecord,
    options?: {
      maskLastSeenWhenHidden?: boolean;
      storagePublicBaseUrl?: string | null;
    },
  ): UserProfileResponseDto {
    const canExposeLastSeen =
      options?.maskLastSeenWhenHidden !== true || profile.showOnlineStatus;

    return {
      id: profile.id,
      userName: profile.userName,
      displayName: profile.displayName,
      profileImage: resolvePublicMediaUrl(
        profile.profileImage,
        options?.storagePublicBaseUrl,
      ),
      bio: profile.bio,
      location: profile.location,
      showOnlineStatus: profile.showOnlineStatus,
      lastSeenAt:
        canExposeLastSeen && profile.lastSeenAt
          ? profile.lastSeenAt.toISOString()
          : null,
    };
  }

  static toOwnProfileResponse(
    profile: UserProfileEntity,
    storagePublicBaseUrl?: string | null,
  ): OwnUserProfileResponseDto {
    return {
      id: profile.id,
      userName: profile.userName,
      displayName: profile.displayName,
      phoneNo: profile.phoneNo,
      dateOfBirth: profile.dateOfBirth
        ? formatDateOnly(profile.dateOfBirth)
        : null,
      profileImage: resolvePublicMediaUrl(
        profile.profileImage,
        storagePublicBaseUrl,
      ),
      bio: profile.bio,
      location: profile.location,
      showOnlineStatus: profile.showOnlineStatus,
      lastSeenAt: profile.lastSeenAt ? profile.lastSeenAt.toISOString() : null,
    };
  }
}
