import { AccountStatus } from "../enums/account-status.enum";
import { AuthProvider } from "../enums/auth-provider.enum";
import { UserRole } from "../enums/user-role.enum";

export const GOOGLE_AUTH_REPOSITORY = Symbol("GOOGLE_AUTH_REPOSITORY");

export interface GoogleAuthUserRecord {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  erasureRequestedAt: Date | null;
  erasureScheduledAt: Date | null;
  erasureCompletedAt: Date | null;
  userName: string;
  displayName: string;
  linkedProviderUserId: string | null;
}

export interface CreateGoogleUserInput {
  email: string;
  provider: AuthProvider;
  providerUserId: string;
  userNameCandidates: string[];
  displayName: string;
  emailVerifiedAt: Date;
}

export interface LinkExternalIdentityInput {
  userId: string;
  provider: AuthProvider;
  providerUserId: string;
  emailVerifiedAt: Date;
}

export interface CreateGoogleUserResult {
  user: GoogleAuthUserRecord;
  createdNewUser: boolean;
  promotedFromPending: boolean;
}

export interface LinkExternalIdentityResult {
  user: GoogleAuthUserRecord;
  promotedFromPending: boolean;
}

export interface IGoogleAuthRepository {
  findByExternalIdentity(
    provider: AuthProvider,
    providerUserId: string,
  ): Promise<GoogleAuthUserRecord | null>;
  findForGoogleAuthByEmail(
    provider: AuthProvider,
    email: string,
  ): Promise<GoogleAuthUserRecord | null>;
  createGoogleUserWithProfile(
    input: CreateGoogleUserInput,
  ): Promise<CreateGoogleUserResult>;
  linkExternalIdentity(
    input: LinkExternalIdentityInput,
  ): Promise<LinkExternalIdentityResult>;
}
