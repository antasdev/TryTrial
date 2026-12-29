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
