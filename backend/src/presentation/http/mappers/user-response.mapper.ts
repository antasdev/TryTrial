import type {
  UserEntity,
  UserProfileEntity,
} from "../../../domain/entities/user.entity";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";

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

export interface CurrentUserResponseDto {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  profile: CurrentUserProfileResponseDto | null;
  hasPlayerProfile: boolean;
  activeClubMembership: null;
}

/**
 * Translates domain UserEntity and UserProfileEntity objects into explicit,
 * sanitized HTTP response DTOs with ISO-serialized dates and no private fields.
 */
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

  static toCurrentUserResponse(entity: UserEntity): CurrentUserResponseDto {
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
            profileImageUrl: entity.profile.profileImage,
            location: entity.profile.location,
            showOnlineStatus: entity.profile.showOnlineStatus,
          }
        : null,
      hasPlayerProfile: false,
      activeClubMembership: null,
    };
  }

  static toProfileResponse(
    profile: UserProfileEntity,
    options?: { maskLastSeenWhenHidden?: boolean },
  ): UserProfileResponseDto {
    const canExposeLastSeen =
      options?.maskLastSeenWhenHidden !== true || profile.showOnlineStatus;

    return {
      id: profile.id,
      userName: profile.userName,
      displayName: profile.displayName,
      profileImage: profile.profileImage,
      bio: profile.bio,
      location: profile.location,
      showOnlineStatus: profile.showOnlineStatus,
      lastSeenAt:
        canExposeLastSeen && profile.lastSeenAt
          ? profile.lastSeenAt.toISOString()
          : null,
    };
  }
}
