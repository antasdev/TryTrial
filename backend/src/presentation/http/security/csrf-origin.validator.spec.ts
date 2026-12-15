import { CsrfTokenInvalidException } from "../../../domain/exceptions/domain.exception";
import {
  CsrfOriginValidator,
  parseAllowedOrigins,
  type RequestWithCookies,
} from "./csrf-origin.validator";

describe("CsrfOriginValidator", () => {
  const validToken = "csrf-token-value-with-sufficient-entropy";

  const makeRequest = (overrides: {
    origin?: string;
    referer?: string;
    csrfHeader?: string;
    csrfCookie?: unknown;
  }): RequestWithCookies => {
    const headers: Record<string, string | undefined> = {
      origin: overrides.origin,
      referer: overrides.referer,
      "x-csrf-token": overrides.csrfHeader,
    };

    return {
      headers,
      cookies:
        overrides.csrfCookie !== undefined
          ? { "XSRF-TOKEN": overrides.csrfCookie }
          : {},
      header: (name: string) => headers[name.toLowerCase()],
    };
  };

  it("parses comma-separated FRONTEND_ORIGIN values and ignores malformed entries", () => {
    const allowed = parseAllowedOrigins(
      "http://localhost:5173/, https://app.trytrial.in/auth , not-a-url",
    );

    expect(Array.from(allowed)).toEqual([
      "http://localhost:5173",
      "https://app.trytrial.in",
    ]);
  });

  it("passes when Origin matches configured FRONTEND_ORIGIN and X-CSRF-Token matches XSRF-TOKEN cookie", () => {
    const req = makeRequest({
      origin: "http://localhost:5173",
      csrfHeader: validToken,
      csrfCookie: validToken,
    });

    expect(() =>
      CsrfOriginValidator.validate(req, "http://localhost:5173"),
    ).not.toThrow();
  });

  it("falls back to Referer origin when Origin header is absent", () => {
    const req = makeRequest({
      referer: "https://app.trytrial.in/dashboard?tab=1",
      csrfHeader: validToken,
      csrfCookie: validToken,
    });

    expect(() =>
      CsrfOriginValidator.validate(
        req,
        "http://localhost:5173,https://app.trytrial.in",
      ),
    ).not.toThrow();
  });

  it("rejects arbitrary, malformed, or missing Origin and Referer headers", () => {
    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "https://evil.example.com",
          csrfHeader: validToken,
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "null",
          csrfHeader: validToken,
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          referer: "https://evil.example.com/attack",
          csrfHeader: validToken,
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          csrfHeader: validToken,
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "http://localhost:5173",
          csrfHeader: validToken,
          csrfCookie: validToken,
        }),
        undefined,
      ),
    ).toThrow(CsrfTokenInvalidException);
  });

  it("rejects missing, short, non-string, or mismatched CSRF cookie and header tokens", () => {
    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "http://localhost:5173",
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "http://localhost:5173",
          csrfHeader: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "http://localhost:5173",
          csrfHeader: "different-csrf-token-value-same-len!!",
          csrfCookie: validToken,
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);

    expect(() =>
      CsrfOriginValidator.validate(
        makeRequest({
          origin: "http://localhost:5173",
          csrfHeader: "short",
          csrfCookie: "short",
        }),
        "http://localhost:5173",
      ),
    ).toThrow(CsrfTokenInvalidException);
  });
});
