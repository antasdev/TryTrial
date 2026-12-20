export function extractSetCookies(
  headers: Record<string, unknown>,
): string[] {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string");
  }
  return typeof raw === "string" ? [raw] : [];
}

export function extractCookieValue(cookies: string[], name: string): string {
  const entry = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!entry) {
    return "";
  }
  return entry.split(";")[0]?.slice(name.length + 1) ?? "";
}

export function parseSetCookieHeaders(
  setCookieHeaders: string[] | string | undefined,
): Record<string, string> {
  const cookies: Record<string, string> = {};
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];

  for (const header of list) {
    const firstPart = header.split(";")[0];
    if (!firstPart) continue;
    const eqIndex = firstPart.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = firstPart.slice(0, eqIndex).trim();
    const value = decodeURIComponent(firstPart.slice(eqIndex + 1).trim());
    cookies[name] = value;
  }

  return cookies;
}
