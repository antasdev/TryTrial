export class DomainException extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class EmailAlreadyRegisteredException extends DomainException {
  constructor() {
    super(
      "EMAIL_ALREADY_REGISTERED",
      "An account with this email address is already registered.",
      409,
    );
  }
}

export class UsernameTakenException extends DomainException {
  constructor() {
    super("USERNAME_TAKEN", "This username is already taken.", 409);
  }
}

export class VerificationSetupUnavailableException extends DomainException {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "Account was created in pending verification status, but verification state could not be initialized. Please retry via resend OTP.",
      503,
      {
        status: "PENDING_VERIFICATION",
        otpSent: false,
        recoveryEndpoint: "/api/v1/auth/resend-otp",
      },
    );
  }
}

export class OtpInvalidOrExpiredException extends DomainException {
  constructor() {
    super(
      "OTP_INVALID_OR_EXPIRED",
      "The verification code is invalid or has expired.",
      400,
    );
  }
}

export class OtpAttemptLimitExceededException extends DomainException {
  constructor() {
    super(
      "OTP_ATTEMPT_LIMIT_EXCEEDED",
      "Maximum OTP verification attempts exceeded. Please request a new OTP.",
      429,
    );
  }
}

export class AccountAlreadyVerifiedException extends DomainException {
  constructor() {
    super(
      "ACCOUNT_ALREADY_VERIFIED",
      "This account email address is already verified.",
      409,
    );
  }
}

export class AccountSuspendedException extends DomainException {
  constructor() {
    super("ACCOUNT_SUSPENDED", "This account has been suspended.", 403);
  }
}

export class AccountInactiveException extends DomainException {
  constructor() {
    super("ACCOUNT_INACTIVE", "This account is inactive.", 403);
  }
}

export class OtpResendCooldownException extends DomainException {
  constructor(message: string, retryAfterSeconds?: number) {
    super(
      "OTP_RESEND_COOLDOWN",
      message,
      429,
      retryAfterSeconds !== undefined ? { retryAfterSeconds } : undefined,
    );
  }
}

export class OtpDeliveryUnavailableException extends DomainException {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "Unable to deliver verification email at this time. Please try again shortly.",
      503,
      {
        otpSent: false,
        resendCooldownSeconds: 0,
      },
    );
  }
}

export class VerificationTokenInvalidException extends DomainException {
  constructor() {
    super(
      "VERIFICATION_TOKEN_INVALID",
      "Verification token is invalid, expired, or has already been used.",
      401,
    );
  }
}

export class InvalidCredentialsException extends DomainException {
  constructor() {
    super("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }
}

export class AccountNotVerifiedException extends DomainException {
  constructor() {
    super(
      "ACCOUNT_NOT_VERIFIED",
      "Please verify your email address before logging in.",
      403,
    );
  }
}

export class AccountErasurePendingException extends DomainException {
  constructor(
    erasureRequestedAt: Date,
    erasureScheduledAt: Date,
    erasureActionToken?: string,
  ) {
    super(
      "ACCOUNT_ERASURE_PENDING",
      "Account erasure is pending during the 30-day grace period.",
      403,
      {
        erasureRequestedAt: erasureRequestedAt.toISOString(),
        erasureScheduledAt: erasureScheduledAt.toISOString(),
        ...(erasureActionToken !== undefined ? { erasureActionToken } : {}),
      },
    );
  }
}

export class RefreshTokenInvalidException extends DomainException {
  constructor() {
    super(
      "REFRESH_TOKEN_INVALID",
      "Refresh token is missing, invalid, or expired.",
      401,
    );
  }
}

export class RefreshTokenReuseDetectedException extends DomainException {
  constructor() {
    super(
      "REFRESH_TOKEN_REUSE_DETECTED",
      "Refresh token reuse detected. Please log in again.",
      401,
    );
  }
}

export class CsrfTokenInvalidException extends DomainException {
  constructor() {
    super(
      "CSRF_TOKEN_INVALID",
      "Invalid or missing CSRF verification token.",
      403,
    );
  }
}

export class AccessTokenUnauthorizedException extends DomainException {
  constructor(
    message = "Authentication token is missing, invalid, or expired.",
  ) {
    super("UNAUTHORIZED", message, 401);
  }
}

export class UserProfileNotFoundException extends DomainException {
  constructor() {
    super("PROFILE_NOT_FOUND", "User profile was not found.", 404);
  }
}

export class PasswordResetTokenInvalidException extends DomainException {
  constructor() {
    super(
      "PASSWORD_RESET_TOKEN_INVALID",
      "Password reset token is invalid or has expired.",
      400,
    );
  }
}

export class PasswordResetCooldownException extends DomainException {
  constructor(message: string, retryAfterSeconds?: number) {
    super(
      "PASSWORD_RESET_COOLDOWN",
      message,
      429,
      retryAfterSeconds !== undefined ? { retryAfterSeconds } : undefined,
    );
  }
}

export class PasswordResetFinalizationException extends DomainException {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "Unable to finalize password reset state at this time. Please sign in with your updated password or request a new reset link.",
      503,
    );
  }
}

export class GoogleStateInvalidException extends DomainException {
  constructor() {
    super(
      "GOOGLE_STATE_INVALID",
      "Google authentication state is missing, invalid, or expired.",
      401,
    );
  }
}

export class GoogleIdTokenInvalidException extends DomainException {
  constructor() {
    super(
      "GOOGLE_ID_TOKEN_INVALID",
      "Google identity verification failed. Please try signing in again.",
      401,
    );
  }
}

export class GoogleEmailNotVerifiedException extends DomainException {
  constructor() {
    super(
      "GOOGLE_EMAIL_NOT_VERIFIED",
      "Your Google account email address must be verified before signing in.",
      403,
    );
  }
}

export class GoogleIdentityAlreadyLinkedException extends DomainException {
  constructor() {
    super(
      "GOOGLE_IDENTITY_ALREADY_LINKED",
      "This Google identity is already linked to another TryTrial account.",
      409,
    );
  }
}

export class GoogleAuthFailedException extends DomainException {
  constructor(
    message = "Google authentication could not be completed. Please try again.",
  ) {
    super("GOOGLE_AUTH_FAILED", message, 400);
  }
}

export class FileValidationFailedException extends DomainException {
  constructor(
    message = "Uploaded file failed validation.",
    details?: unknown,
  ) {
    super("FILE_VALIDATION_FAILED", message, 400, details);
  }
}

export class UploadAuthorizationException extends DomainException {
  constructor(
    message = "You are not authorized to access or attach this upload.",
  ) {
    super("FORBIDDEN", message, 403);
  }
}

export class StorageServiceUnavailableException extends DomainException {
  constructor(
    message = "Object storage service is currently unavailable. Please try again later.",
  ) {
    super("STORAGE_UNAVAILABLE", message, 503);
  }
}

export class ErasureCancellationExpiredException extends DomainException {
  constructor() {
    super(
      "ERASURE_CANCELLATION_EXPIRED",
      "Account erasure grace period has expired or erasure is no longer cancellable.",
      409,
    );
  }
}

export class ErasureCancellationFinalizationException extends DomainException {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "Account erasure was cancelled, but the cancellation action token could not be finalized at this time. Please check erasure status before retrying.",
      503,
    );
  }
}

export class ForbiddenActionException extends DomainException {
  constructor(message = "You do not have permission to perform this action.") {
    super("FORBIDDEN", message, 403);
  }
}

export class ResourceNotFoundException extends DomainException {
  constructor(message = "The requested resource was not found.") {
    super("RESOURCE_NOT_FOUND", message, 404);
  }
}

export class InvalidAccountStateException extends DomainException {
  constructor(message = "Account state does not permit this operation.") {
    super("INVALID_ACCOUNT_STATE", message, 422);
  }
}

export class AdminSessionRevocationUnavailableException extends DomainException {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "User account status was updated to BLOCKED, but active session revocation in Redis could not be completed. Please retry or verify Redis availability.",
      503,
    );
  }
}

export class CannotBlockSelfException extends DomainException {
  constructor() {
    super("CANNOT_BLOCK_SELF", "Users cannot block themselves.", 400);
  }
}

export class UserAlreadyBlockedException extends DomainException {
  constructor() {
    super(
      "USER_ALREADY_BLOCKED",
      "You have already blocked this user.",
      409,
    );
  }
}

export class UserNotFoundException extends DomainException {
  constructor() {
    super("USER_NOT_FOUND", "Target user was not found.", 404);
  }
}

export class BlockRelationshipNotFoundException extends DomainException {
  constructor() {
    super(
      "BLOCK_RELATIONSHIP_NOT_FOUND",
      "Block relationship was not found.",
      404,
    );
  }
}

export class PlayerProfileAlreadyExistsException extends DomainException {
  constructor() {
    super(
      "PLAYER_PROFILE_ALREADY_EXISTS",
      "A player profile already exists for this user.",
      409,
    );
  }
}

export class PlayerProfileNotFoundException extends DomainException {
  constructor() {
    super("PLAYER_PROFILE_NOT_FOUND", "Player profile was not found.", 404);
  }
}

export class PositionNotFoundException extends DomainException {
  constructor() {
    super("POSITION_NOT_FOUND", "Playing position was not found.", 404);
  }
}

export class DuplicatePlayerPositionException extends DomainException {
  constructor() {
    super(
      "DUPLICATE_PLAYER_POSITION",
      "This playing position is already assigned to the player profile.",
      409,
    );
  }
}

export class PrimaryPositionConflictException extends DomainException {
  constructor() {
    super(
      "PRIMARY_POSITION_CONFLICT",
      "Only one primary playing position may be assigned at a time.",
      409,
    );
  }
}

export class PlayerPositionNotFoundException extends DomainException {
  constructor() {
    super(
      "PLAYER_POSITION_NOT_FOUND",
      "Playing position is not assigned to this player profile.",
      404,
    );
  }
}

export class SkillNotFoundException extends DomainException {
  constructor() {
    super("SKILL_NOT_FOUND", "Football skill was not found.", 404);
  }
}

export class DuplicatePlayerSkillException extends DomainException {
  constructor() {
    super(
      "DUPLICATE_PLAYER_SKILL",
      "This skill is already assigned to the player profile.",
      409,
    );
  }
}

export class PlayerSkillNotFoundException extends DomainException {
  constructor() {
    super(
      "PLAYER_SKILL_NOT_FOUND",
      "Football skill is not assigned to this player profile.",
      404,
    );
  }
}

export class PlayerProfileValidationException extends DomainException {
  constructor(message: string, field?: string) {
    super(
      "VALIDATION_ERROR",
      "Request validation failed.",
      400,
      field ? [{ field, message }] : [{ field: "body", message }],
    );
  }
}

export class AlreadyClubManagerException extends DomainException {
  constructor() {
    super(
      "ALREADY_CLUB_MANAGER",
      "You already hold an active club manager membership.",
      409,
    );
  }
}

export class ManagerApplicationPendingException extends DomainException {
  constructor() {
    super(
      "MANAGER_APPLICATION_PENDING",
      "You already have a pending club manager application.",
      409,
    );
  }
}

export class ManagerApplicationCooldownException extends DomainException {
  constructor(eligibleAt: Date) {
    super(
      "MANAGER_APPLICATION_COOLDOWN",
      "You must wait 30 days after a rejected application before submitting a new application.",
      409,
      { eligibleAt: eligibleAt.toISOString() },
    );
  }
}

export class InvalidApplicationStateException extends DomainException {
  constructor(
    message = "Manager application has already been reviewed and is not pending.",
  ) {
    super("INVALID_APPLICATION_STATE", message, 409);
  }
}

export class ManagerApprovalRequiredException extends DomainException {
  constructor(
    message = "An approved, unlinked manager application is required to create a club.",
  ) {
    super("MANAGER_APPROVAL_REQUIRED", message, 403);
  }
}

export class UnauthorizedClubActionException extends DomainException {
  constructor(
    message = "Only the active manager of this club is authorized to perform this action.",
  ) {
    super("UNAUTHORIZED_CLUB_ACTION", message, 403);
  }
}

export class UserAlreadyInClubException extends DomainException {
  constructor() {
    super(
      "USER_ALREADY_IN_CLUB",
      "You already hold an active club membership.",
      409,
    );
  }
}

export class ClubNameExistsInDistrictException extends DomainException {
  constructor() {
    super(
      "CLUB_NAME_EXISTS_IN_DISTRICT",
      "A club with this name already exists in the selected district.",
      409,
    );
  }
}

export class InvalidClubStateException extends DomainException {
  constructor(
    message = "Club is not active and cannot perform this operation.",
  ) {
    super("INVALID_CLUB_STATE", message, 409);
  }
}

export class ClubHasActivePlayersException extends DomainException {
  constructor() {
    super(
      "CLUB_HAS_ACTIVE_PLAYERS",
      "Club cannot be deactivated while active player memberships still exist.",
      422,
    );
  }
}

export class SelfInvitationValidationException extends DomainException {
  constructor() {
    super("VALIDATION_ERROR", "Request validation failed.", 400, [
      {
        field: "invitedUserId",
        message: "You cannot invite yourself to the club.",
      },
    ]);
  }
}

export class UserBlockRestrictedException extends DomainException {
  constructor(
    message = "Action is restricted due to a user block relationship.",
  ) {
    super("USER_BLOCK_RESTRICTED", message, 403);
  }
}

export class DuplicatePendingInvitationException extends DomainException {
  constructor() {
    super(
      "DUPLICATE_PENDING_INVITATION",
      "A pending invitation already exists for this user and club.",
      409,
    );
  }
}

export class InvitationNotPendingException extends DomainException {
  constructor() {
    super(
      "INVITATION_NOT_PENDING",
      "This club invitation is no longer pending.",
      409,
    );
  }
}

export class InvitationExpiredException extends DomainException {
  constructor() {
    super("INVITATION_EXPIRED", "This club invitation has expired.", 409);
  }
}

export class DuplicatePendingJoinRequestException extends DomainException {
  constructor() {
    super(
      "DUPLICATE_PENDING_JOIN_REQUEST",
      "A pending join request already exists for this user and club.",
      409,
    );
  }
}

export class RemovedPlayerMustBeInvitedException extends DomainException {
  constructor() {
    super(
      "REMOVED_PLAYER_MUST_BE_INVITED",
      "Previously removed players must receive a manager invitation to rejoin this club.",
      403,
    );
  }
}

export class JoinRequestCooldownException extends DomainException {
  constructor(eligibleToRequestAt: Date) {
    super(
      "JOIN_REQUEST_COOLDOWN",
      "You must wait 7 days after a rejected join request before applying to this club again.",
      409,
      { eligibleToRequestAt: eligibleToRequestAt.toISOString() },
    );
  }
}

export class InvalidRequestStateException extends DomainException {
  constructor() {
    super(
      "INVALID_REQUEST_STATE",
      "This club join request is no longer pending.",
      409,
    );
  }
}

export class ManagerCannotLeaveClubException extends DomainException {
  constructor() {
    super(
      "MANAGER_CANNOT_LEAVE_CLUB",
      "The active club manager cannot leave the club directly. Transfer manager responsibility or deactivate the club first.",
      422,
    );
  }
}

export class ActiveMembershipNotFoundException extends DomainException {
  constructor() {
    super(
      "ACTIVE_MEMBERSHIP_NOT_FOUND",
      "You do not hold an active membership in this club.",
      404,
    );
  }
}

export class CannotRemoveSelfAsManagerException extends DomainException {
  constructor() {
    super(
      "CANNOT_REMOVE_SELF_AS_MANAGER",
      "Managers cannot remove themselves using the member removal endpoint.",
      422,
    );
  }
}

export class ActivePlayerMembershipNotFoundException extends DomainException {
  constructor() {
    super(
      "ACTIVE_PLAYER_MEMBERSHIP_NOT_FOUND",
      "Target user does not hold an active player membership in this club.",
      404,
    );
  }
}

export class PendingTransferExistsException extends DomainException {
  constructor() {
    super(
      "PENDING_TRANSFER_EXISTS",
      "A pending manager transfer already exists for this club.",
      409,
    );
  }
}

export class InvalidTransferTargetException extends DomainException {
  constructor(
    message = "Proposed manager must be an active player member of the same club.",
  ) {
    super("INVALID_TRANSFER_TARGET", message, 422);
  }
}

export class TransferExpiredException extends DomainException {
  constructor() {
    super("TRANSFER_EXPIRED", "This manager transfer request has expired.", 409);
  }
}

export class InvalidTransferStateException extends DomainException {
  constructor() {
    super(
      "INVALID_TRANSFER_STATE",
      "This manager transfer request is no longer pending.",
      409,
    );
  }
}

export class SoleClubManagerAccountLifecycleException extends DomainException {
  constructor() {
    super(
      "SOLE_CLUB_MANAGER_CANNOT_DEACTIVATE",
      "You cannot deactivate or erase your account while you are the sole active manager of an active club. Transfer manager responsibility or deactivate the club first.",
      422,
    );
  }
}
