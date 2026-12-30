import { AccountStatus } from "../../domain/enums/account-status.enum";
import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { UserRole } from "../../domain/enums/user-role.enum";

export interface ActiveClubMembershipPublicView {
  membershipId: string;
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: string;
}

export interface LoginCommand {
  email: string;
  password: string;
}

export interface LoginPublicUser {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string;
  displayName: string;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipPublicView | null;
}

export interface LoginPublicResult {
  accessToken: string;
  expiresInSeconds: number;
  user: LoginPublicUser;
}

export interface LoginExecutionResult {
  response: LoginPublicResult;
  refreshToken: string;
  refreshExpiresInSeconds: number;
  csrfToken: string;
}
