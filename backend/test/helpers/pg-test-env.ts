import * as dotenv from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";

export interface ValidatedPgTestEnv {
  databaseTestUrl: string;
  directTestUrl?: string;
}

function parseEnvFileIfPresent(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  return dotenv.parse(fs.readFileSync(filePath, "utf8"));
}

function parseHostname(rawUrl: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`${label} must use postgresql:// or postgres://.`);
  }

  if (!parsed.hostname) {
    throw new Error(`${label} must include a database hostname.`);
  }

  return parsed.hostname.toLowerCase();
}

function collectDisallowedNonTestHosts(backendDir: string): Set<string> {
  const disallowedHosts = new Set<string>();
  const nonTestFiles = [".env", ".env.development", ".env.production"];
  const urlKeys = ["DATABASE_URL", "DIRECT_URL"];

  for (const filename of nonTestFiles) {
    const vars = parseEnvFileIfPresent(path.resolve(backendDir, filename));
    for (const key of urlKeys) {
      const value = vars[key]?.trim();
      if (!value) continue;
      try {
        disallowedHosts.add(new URL(value).hostname.toLowerCase());
      } catch {
        // Ignore unparseable placeholder entries in non-test files.
      }
    }
  }

  return disallowedHosts;
}

/**
 * Loads `backend/.env.test` explicitly without ever reading `.env` or `.env.development`
 * as a fallback, and rejects any endpoint matching production or development hosts.
 */
export function resolveSafePgTestEnv(
  backendDir: string = path.resolve(__dirname, "../.."),
): ValidatedPgTestEnv {
  const envTestVars = parseEnvFileIfPresent(
    path.resolve(backendDir, ".env.test"),
  );

  const databaseTestUrl =
    process.env["DATABASE_TEST_URL"]?.trim() ||
    envTestVars["DATABASE_TEST_URL"]?.trim() ||
    "";

  if (!databaseTestUrl) {
    throw new Error(
      "DATABASE_TEST_URL is required (set it in backend/.env.test or the process environment). Never falling back to DATABASE_URL.",
    );
  }

  const testHost = parseHostname(databaseTestUrl, "DATABASE_TEST_URL");
  const disallowedHosts = collectDisallowedNonTestHosts(backendDir);

  if (disallowedHosts.has(testHost)) {
    throw new Error(
      "Refusing to run PostgreSQL tests: DATABASE_TEST_URL host matches a production or development database host.",
    );
  }

  const currentDatabaseUrl = process.env["DATABASE_URL"]?.trim();
  if (currentDatabaseUrl) {
    try {
      const currentHost = new URL(currentDatabaseUrl).hostname.toLowerCase();
      if (currentHost === testHost && currentDatabaseUrl === databaseTestUrl) {
        // Allowed only when caller explicitly mapped DATABASE_URL from DATABASE_TEST_URL,
        // already verified above not to be in .env / .env.development / .env.production.
      }
    } catch {
      // Ignore malformed ambient DATABASE_URL.
    }
  }

  const directTestUrl =
    process.env["DIRECT_TEST_URL"]?.trim() ||
    envTestVars["DIRECT_TEST_URL"]?.trim() ||
    undefined;

  if (directTestUrl) {
    const directHost = parseHostname(directTestUrl, "DIRECT_TEST_URL");
    if (disallowedHosts.has(directHost)) {
      throw new Error(
        "Refusing to run PostgreSQL migrations/tests: DIRECT_TEST_URL host matches a production or development database host.",
      );
    }
  }

  return {
    databaseTestUrl,
    ...(directTestUrl ? { directTestUrl } : {}),
  };
}
