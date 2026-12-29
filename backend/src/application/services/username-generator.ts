const MAX_USERNAME_LENGTH = 50;
const MAX_NUMBERED_SUFFIXES = 99;
const MAX_DISPLAY_NAME_LENGTH = 100;
const FALLBACK_USERNAME_BASE = "player";
const FALLBACK_DISPLAY_NAME = "TryTrial Player";

function sanitizeEmailPrefix(
  email: string,
  fallbackBase: string = FALLBACK_USERNAME_BASE,
): string {
  const localPart = email.trim().toLowerCase().split("@")[0] ?? "";
  const normalized = localPart
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (normalized.length >= 3 && /[a-z]/.test(normalized)) {
    return normalized;
  }

  if (normalized.length > 0 && /[a-z]/.test(normalized)) {
    return `${normalized}_user`;
  }

  return fallbackBase;
}

/**
 * Produces deterministic ordered username candidates from an email address
 * (`<prefix>`, `<prefix>01`, `<prefix>02`, ...) compatible with UserProfile limits.
 */
export function buildUsernameCandidates(
  email: string,
  fallbackBase: string = FALLBACK_USERNAME_BASE,
): string[] {
  const sanitized = sanitizeEmailPrefix(email, fallbackBase);
  const candidates: string[] = [];

  candidates.push(sanitized.slice(0, MAX_USERNAME_LENGTH));

  for (let i = 1; i <= MAX_NUMBERED_SUFFIXES; i += 1) {
    const suffix = i < 10 ? `0${i}` : String(i);
    const maxBaseLength = MAX_USERNAME_LENGTH - suffix.length;
    const base = sanitized.slice(0, maxBaseLength);
    candidates.push(`${base}${suffix}`);
  }

  return candidates;
}

export function buildGoogleUsernameCandidates(email: string): string[] {
  return buildUsernameCandidates(email, FALLBACK_USERNAME_BASE);
}

/**
 * Normalizes a Google OIDC profile display name while falling back cleanly
 * when Google returns an absent or short display name.
 */
export function resolveGoogleDisplayName(
  rawDisplayName: string | null | undefined,
  fallbackUserName: string,
): string {
  const trimmed =
    typeof rawDisplayName === "string"
      ? rawDisplayName.trim().replace(/\s+/g, " ")
      : "";

  if (trimmed.length >= 2) {
    return trimmed.slice(0, MAX_DISPLAY_NAME_LENGTH);
  }

  const normalizedFallback = fallbackUserName.trim();
  if (normalizedFallback.length >= 2) {
    return normalizedFallback.slice(0, MAX_DISPLAY_NAME_LENGTH);
  }

  return FALLBACK_DISPLAY_NAME;
}
