import { AccountStatus } from "../enums/account-status.enum";
import { ClubMembershipRole } from "../enums/club-membership-role.enum";
import { UserRole } from "../enums/user-role.enum";

export interface ActiveClubMembershipSummary {
  membershipId: string;
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: Date;
}

export interface UserProfileEntity {
  id: string;
  userId: string;
  userName: string;
  displayName: string;
  phoneNo: string | null;
  dateOfBirth: Date | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  showOnlineStatus: boolean;
  lastSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserEntity {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  blockedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCancelledAt: Date | null;
  erasureCompletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  profile?: UserProfileEntity | null;
  hasPlayerProfile?: boolean;
  activeClubMembership?: ActiveClubMembershipSummary | null;
}
