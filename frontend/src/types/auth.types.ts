export const ACCOUNT_STATUS = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  BLOCKED: 'BLOCKED',
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUS)[keyof typeof ACCOUNT_STATUS];

export const USER_ROLE = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;

export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE];

export type ClubMembershipRole = 'MANAGER' | 'PLAYER';

export interface ActiveClubMembershipSummary {
  membershipId: string;
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: string;
}

export interface ApiMeta {
  requestId: string;
  timestamp: string;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiValidationIssue {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorEnvelope {
  success: false;
  error: ApiErrorBody;
  meta: ApiMeta;
}

/** Exact payload accepted by POST /api/v1/auth/register */
export interface RegisterRequestPayload {
  email: string;
  password: string;
  userName: string;
  displayName: string;
}

/** Exact response data returned by POST /api/v1/auth/register */
export interface RegisterUserResult {
  userId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  verificationToken: string;
  verificationTokenExpiresInSeconds: number;
  otpSent: boolean;
  otpExpiresInSeconds: number;
  resendCooldownSeconds: number;
}

/** Exact payload accepted by POST /api/v1/auth/verify-email */
export interface VerifyEmailRequestPayload {
  email: string;
  otp: string;
}

/** Exact response data returned by POST /api/v1/auth/verify-email */
export interface VerifyEmailResult {
  userId: string;
  status: AccountStatus;
  emailVerifiedAt: string;
}

/** Exact payload accepted by POST /api/v1/auth/resend-otp */
export interface ResendOtpRequestPayload {
  email: string;
}

/** Exact response data returned by POST /api/v1/auth/resend-otp */
export interface ResendOtpResult {
  otpSent: boolean;
  otpExpiresInSeconds: number;
  resendCooldownSeconds: number;
}

/** Exact payload accepted by POST /api/v1/auth/verification-status */
export interface VerificationStatusRequestPayload {
  verificationToken: string;
}

/** Exact response data returned by POST /api/v1/auth/verification-status */
export interface VerificationStatusResult {
  status: AccountStatus;
  isVerified: boolean;
  emailVerifiedAt: string | null;
  resendAvailableAt: string | null;
}

/** Exact payload accepted by POST /api/v1/auth/login */
export interface LoginRequestPayload {
  email: string;
  password: string;
}

/** Exact user shape returned inside POST /api/v1/auth/login */
export interface LoginUser {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  userName: string;
  displayName: string;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipSummary | null;
}

/** Exact response data returned by POST /api/v1/auth/login */
export interface LoginResult {
  accessToken: string;
  expiresInSeconds: number;
  user: LoginUser;
}

/** Exact response data returned by POST /api/v1/auth/refresh */
export interface RefreshResult {
  accessToken: string;
  expiresInSeconds: number;
}

/** Exact response data returned by POST /api/v1/auth/logout */
export interface LogoutResult {
  loggedOut: boolean;
}

/** Exact payload accepted by POST /api/v1/auth/forgot-password */
export interface ForgotPasswordRequestPayload {
  email: string;
}

/** Exact response data returned by POST /api/v1/auth/forgot-password */
export interface ForgotPasswordResult {
  requested: boolean;
  message: string;
}

/** Exact payload accepted by POST /api/v1/auth/reset-password */
export interface ResetPasswordRequestPayload {
  token: string;
  newPassword: string;
}

/** Exact response data returned by POST /api/v1/auth/reset-password */
export interface ResetPasswordResult {
  passwordReset: boolean;
  message: string;
}

/** Exact profile shape returned inside GET /api/v1/auth/me */
export interface CurrentUserProfile {
  userName: string;
  displayName: string;
  profileImageUrl: string | null;
  location: string | null;
  showOnlineStatus: boolean;
}

/** Exact response data returned by GET /api/v1/auth/me */
export interface CurrentUserResult {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  profile: CurrentUserProfile | null;
  hasPlayerProfile: boolean;
  activeClubMembership: ActiveClubMembershipSummary | null;
}

export interface NormalizedApiError {
  statusCode: number | null;
  code: string;
  message: string;
  details?: unknown;
  isNetworkError: boolean;
}
