import {
  AccessTokenUnauthorizedException,
  CannotBlockSelfException,
} from "../exceptions/domain.exception";

/**
 * Enforces core directional user-blocking invariants independent of persistence
 * and transport frameworks.
 */
export function assertValidBlockPair(
  blockerUserId: string,
  blockedUserId: string,
): void {
  const normalizedBlocker = blockerUserId.trim();
  const normalizedBlocked = blockedUserId.trim();

  if (!normalizedBlocker) {
    throw new AccessTokenUnauthorizedException();
  }

  if (normalizedBlocker === normalizedBlocked) {
    throw new CannotBlockSelfException();
  }
}
