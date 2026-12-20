"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

const backendDir = path.resolve(__dirname, "../..");

const APPROVED_LOCAL_REDIS_HOSTS = new Set(["127.0.0.1", "localhost"]);

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  return dotenv.parse(fs.readFileSync(filePath, "utf8"));
}

function canonicalHostForIsolation(hostname) {
  return APPROVED_LOCAL_REDIS_HOSTS.has(hostname) ? "localhost" : hostname;
}

function getValidatedRedisHost(rawUrl) {
  let parsed;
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

function getDisallowedRedisHosts(targetBackendDir = backendDir) {
  const disallowed = new Set();
  for (const filename of [".env", ".env.development", ".env.production"]) {
    const vars = parseEnvFile(path.resolve(targetBackendDir, filename));
    const value = (vars.REDIS_URL || "").trim();
    if (!value) continue;
    try {
      disallowed.add(
        canonicalHostForIsolation(new URL(value).hostname.toLowerCase()),
      );
    } catch {
      // Ignore malformed entries.
    }
  }
  return disallowed;
}

function loadValidatedRedisTestUrl(targetBackendDir = backendDir) {
  const envTest = parseEnvFile(path.resolve(targetBackendDir, ".env.test"));
  const redisTestUrl = (
    process.env.REDIS_TEST_URL ||
    envTest.REDIS_TEST_URL ||
    ""
  ).trim();

  if (!redisTestUrl) {
    throw new Error(
      "REDIS_TEST_URL is required in backend/.env.test or the environment. Never falling back to REDIS_URL.",
    );
  }

  const testHost = getValidatedRedisHost(redisTestUrl);
  const disallowed = getDisallowedRedisHosts(targetBackendDir);
  if (disallowed.has(canonicalHostForIsolation(testHost))) {
    throw new Error(
      "Refusing to run Redis integration tests against a production or development Redis host.",
    );
  }

  return redisTestUrl;
}

if (require.main === module) {
  try {
    const redisTestUrl = loadValidatedRedisTestUrl();
    execFileSync(
      "npx",
      ["jest", "--config", "./test/jest-redis.json", ...process.argv.slice(2)],
      {
        cwd: backendDir,
        stdio: "inherit",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          NODE_ENV: "test",
          REDIS_TEST_URL: redisTestUrl,
        },
      },
    );
  } catch (error) {
    if (error && typeof error === "object" && "status" in error) {
      process.exit(typeof error.status === "number" ? error.status : 1);
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

module.exports = {
  getValidatedRedisHost,
  getDisallowedRedisHosts,
  loadValidatedRedisTestUrl,
};
