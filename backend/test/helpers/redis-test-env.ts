import * as dotenv from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";

const APPROVED_LOCAL_REDIS_HOSTS = new Set(["127.0.0.1", "localhost"]);

function parseEnvFileIfPresent(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  return dotenv.parse(fs.readFileSync(filePath, "utf8"));
}

function canonicalHostForIsolation(hostname: string): string {
  return APPROVED_LOCAL_REDIS_HOSTS.has(hostname) ? "localhost" : hostname;
}

function parseRedisHostname(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("REDIS_TEST_URL is not a valid URL.");
  }

  if (parsed.protocol !== "rediss:" && parsed.protocol !== "redis:") {
    throw new Error(
      "REDIS_TEST_URL must use rediss:// (remote) or redis:// for approved localhost addresses (127.0.0.1, localhost).",
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error("REDIS_TEST_URL must include a hostname.");
  }

  if (parsed.protocol === "redis:" && !APPROVED_LOCAL_REDIS_HOSTS.has(hostname)) {
    throw new Error(
      "Plain redis:// REDIS_TEST_URL is permitted only for approved localhost addresses (127.0.0.1 or localhost). Use rediss:// for remote test Redis instances.",
    );
  }

  return hostname;
}

function collectDisallowedNonTestRedisHosts(backendDir: string): Set<string> {
  const disallowed = new Set<string>();
  for (const filename of [".env", ".env.development", ".env.production"]) {
    const vars = parseEnvFileIfPresent(path.resolve(backendDir, filename));
    const value = vars["REDIS_URL"]?.trim();
    if (!value) continue;
    try {
      disallowed.add(
        canonicalHostForIsolation(new URL(value).hostname.toLowerCase()),
      );
    } catch {
      // Ignore malformed non-test placeholders.
    }
  }
  return disallowed;
}

/**
 * Loads `REDIS_TEST_URL` from `process.env` or `backend/.env.test` exclusively,
 * never falling back to `REDIS_URL`, allowing plain `redis://` only for
 * approved localhost addresses (`127.0.0.1`, `localhost`) or `rediss://` for
 * dedicated remote test Redis, and rejecting dev/prod Redis hostnames.
 */
export function resolveSafeRedisTestUrl(
  backendDir: string = path.resolve(__dirname, "../.."),
): string {
  const envTestVars = parseEnvFileIfPresent(
    path.resolve(backendDir, ".env.test"),
  );

  const redisTestUrl =
    process.env["REDIS_TEST_URL"]?.trim() ||
    envTestVars["REDIS_TEST_URL"]?.trim() ||
    "";

  if (!redisTestUrl) {
    throw new Error(
      "REDIS_TEST_URL is required (set it in backend/.env.test or the process environment). Never falling back to REDIS_URL.",
    );
  }

  const testHost = parseRedisHostname(redisTestUrl);
  const disallowedHosts = collectDisallowedNonTestRedisHosts(backendDir);

  if (disallowedHosts.has(canonicalHostForIsolation(testHost))) {
    throw new Error(
      "Refusing to run Redis integration tests: REDIS_TEST_URL host matches a production or development Redis host.",
    );
  }

  return redisTestUrl;
}
