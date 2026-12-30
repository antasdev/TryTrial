import type {
  ActiveClubMembershipSummary,
  UserEntity,
  UserProfileEntity,
} from "../entities/user.entity";
import { AccountStatus } from "../enums/account-status.enum";
import { UserRole } from "../enums/user-role.enum";

export const USER_REPOSITORY = Symbol("USER_REPOSITORY");

export interface CreatePendingUserInput {
  email: string;
  passwordHash: string;
  userName: string;
  displayName: string;
  hasPlayerProfile?: boolean;
  activeClubMembership?: ActiveClubMembershipSummary | null;
}

export interface CreatedPendingUser {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string;
  displayName: string;
  hasPlayerProfile?: boolean;
  activeClubMembership?: ActiveClubMembershipSummary | null;
}

export interface VerificationUserRecord {
  userId: string;
  email: string;
  displayName?: string;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

export interface LoginUserRecord {
  userId: string;
  email: string;
  passwordHash: string | null;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
  userName: string;
  displayName: string;
  hasPlayerProfile?: boolean;
  activeClubMembership?: ActiveClubMembershipSummary | null;
}

export interface SessionUserRecord {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

export interface PasswordResetUserRecord {
  userId: string;
  email: string;
  displayName?: string;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

export type ActivatePendingUserOutcome =
  | { status: "ACTIVATED"; user: VerificationUserRecord }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_ACTIVE"; user: VerificationUserRecord }
  | { status: "BLOCKED"; user: VerificationUserRecord }
  | { status: "INACTIVE"; user: VerificationUserRecord };

export interface UpdateOwnProfileInput {
  userName?: string;
  displayName?: string;
  phoneNo?: string | null;
  dateOfBirth?: Date | null;
  bio?: string | null;
  location?: string | null;
  showOnlineStatus?: boolean;
}

export interface UpdateOwnProfileImageResult {
  profile: UserProfileEntity;
  previousProfileImage: string | null;
}

export interface PublicUserProfileRecord {
  id: string;
  userId: string;
  userName: string;
  displayName: string;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: Date | null;
}

export interface IUserRepository {
  findById(id: string): Promise<UserEntity | null>;
  findOwnProfileByUserId(userId: string): Promise<UserProfileEntity | null>;
  findPublicProfileByUserId(
    userId: string,
  ): Promise<PublicUserProfileRecord | null>;
  updateOwnProfileByUserId(
    userId: string,
    input: UpdateOwnProfileInput,
  ): Promise<UserProfileEntity | null>;
  updateOwnProfileImageByUserId(
    userId: string,
    profileImage: string,
  ): Promise<UpdateOwnProfileImageResult | null>;
  existsByEmail(email: string): Promise<boolean>;
  existsByUserName(userName: string): Promise<boolean>;
  createPendingUserWithProfile(
    input: CreatePendingUserInput,
  ): Promise<CreatedPendingUser>;
  findForVerificationByEmail(
    email: string,
  ): Promise<VerificationUserRecord | null>;
  findForVerificationById(
    userId: string,
  ): Promise<VerificationUserRecord | null>;
  findForLoginByEmail(email: string): Promise<LoginUserRecord | null>;
  findForSessionById(userId: string): Promise<SessionUserRecord | null>;
  findForPasswordResetByEmail(
    email: string,
  ): Promise<PasswordResetUserRecord | null>;
  findForPasswordResetById(
    userId: string,
  ): Promise<PasswordResetUserRecord | null>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<boolean>;
  activatePendingUser(
    userId: string,
    emailVerifiedAt: Date,
  ): Promise<ActivatePendingUserOutcome>;
}
