import { timingSafeEqual } from "node:crypto";
import { CsrfTokenInvalidException } from "../../../domain/exceptions/domain.exception";

const MIN_CSRF_TOKEN_LENGTH = 16;
const MAX_CSRF_TOKEN_LENGTH = 512;

export interface RequestWithCookies {
  headers?: Record<string, string | string[] | undefined>;
  header?: (name: string) => string | undefined;
  cookies?: Record<string, unknown>;
}

/**
 * Parses comma-separated origin URLs into normalized origin strings (scheme + host + port).
 */
export function parseAllowedOrigins(
  rawOrigins: string | undefined,
): Set<string> {
  const allowed = new Set<string>();
  if (!rawOrigins) {
    return allowed;
  }

  for (const part of rawOrigins.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.origin && parsed.origin !== "null") {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed configured origin entries; fail closed on validation.
    }
  }

  return allowed;
}

/**
 * Enforces Origin/Referer verification against configured FRONTEND_ORIGIN
 * values and timing-safe double-submit CSRF matching for cookie endpoints.
 */
export class CsrfOriginValidator {
  static validate(
    request: RequestWithCookies,
    configuredOrigins: string | undefined,
  ): void {
    const allowedOrigins = parseAllowedOrigins(configuredOrigins);
    if (allowedOrigins.size === 0) {
      throw new CsrfTokenInvalidException();
    }

    CsrfOriginValidator.validateOriginOrReferer(request, allowedOrigins);
    CsrfOriginValidator.validateDoubleSubmitToken(request);
  }

  private static validateOriginOrReferer(
    request: RequestWithCookies,
    allowedOrigins: Set<string>,
  ): void {
    const originHeader = CsrfOriginValidator.getSingleHeader(request, "origin");
    if (originHeader !== undefined) {
      const normalizedOrigin =
        CsrfOriginValidator.normalizeOriginValue(originHeader);
      if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
        throw new CsrfTokenInvalidException();
      }
      return;
    }

    const refererHeader = CsrfOriginValidator.getSingleHeader(
      request,
      "referer",
    );
    if (refererHeader !== undefined) {
      const normalizedRefererOrigin =
        CsrfOriginValidator.normalizeOriginValue(refererHeader);
      if (
        !normalizedRefererOrigin ||
        !allowedOrigins.has(normalizedRefererOrigin)
      ) {
        throw new CsrfTokenInvalidException();
      }
      return;
    }

    throw new CsrfTokenInvalidException();
  }

  private static validateDoubleSubmitToken(request: RequestWithCookies): void {
    const rawCookieToken = request.cookies?.["XSRF-TOKEN"];
    const cookieToken =
      typeof rawCookieToken === "string" ? rawCookieToken.trim() : "";
    const headerToken =
      CsrfOriginValidator.getSingleHeader(request, "x-csrf-token")?.trim() ??
      "";

    if (
      cookieToken.length < MIN_CSRF_TOKEN_LENGTH ||
      cookieToken.length > MAX_CSRF_TOKEN_LENGTH ||
      headerToken.length < MIN_CSRF_TOKEN_LENGTH ||
      headerToken.length > MAX_CSRF_TOKEN_LENGTH
    ) {
      throw new CsrfTokenInvalidException();
    }

    const cookieBuf = Buffer.from(cookieToken, "utf8");
    const headerBuf = Buffer.from(headerToken, "utf8");

    if (
      cookieBuf.length !== headerBuf.length ||
      !timingSafeEqual(cookieBuf, headerBuf)
    ) {
      throw new CsrfTokenInvalidException();
    }
  }

  private static getSingleHeader(
    request: RequestWithCookies,
    headerName: string,
  ): string | undefined {
    const raw =
      typeof request.header === "function"
        ? request.header(headerName)
        : request.headers?.[headerName];

    if (typeof raw === "string") {
      return raw;
    }
    return undefined;
  }

  private static normalizeOriginValue(rawValue: string): string | null {
    const trimmed = rawValue.trim();
    if (!trimmed || trimmed.toLowerCase() === "null") {
      return null;
    }

    try {
      const parsed = new URL(trimmed);
      if (!parsed.origin || parsed.origin === "null") {
        return null;
      }
      return parsed.origin;
    } catch {
      return null;
    }
  }
}
