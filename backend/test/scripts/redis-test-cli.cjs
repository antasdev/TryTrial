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

const LOCAL_TEST_REDIS_CONTAINER = "trytrial-redis-test";
const REDIS_READINESS_TIMEOUT_MS = 10_000;
const REDIS_PING_TIMEOUT_MS = 1_500;
const REDIS_POLL_INTERVAL_MS = 250;

async function pingRedisEndpoint(redisTestUrl) {
  const Redis = require("ioredis");
  const client = new Redis(redisTestUrl, {
    lazyConnect: true,
    connectTimeout: REDIS_PING_TIMEOUT_MS,
    commandTimeout: REDIS_PING_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  client.on("error", () => {});

  try {
    await client.connect();
    const pong = await client.ping();
    return pong === "PONG";
  } finally {
    if (client.status === "wait" || client.status === "end") {
      client.disconnect();
    } else {
      await client.quit().catch(() => {
        client.disconnect();
      });
    }
  }
}

function getLocalContainerStatus() {
  try {
    return execFileSync(
      "docker",
      [
        "inspect",
        LOCAL_TEST_REDIS_CONTAINER,
        "--format",
        "{{.State.Status}}",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  } catch {
    return null;
  }
}

async function ensureRedisTestReady(redisTestUrl) {
  const parsed = new URL(redisTestUrl);
  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port || "6379";

  try {
    if (await pingRedisEndpoint(redisTestUrl)) {
      return;
    }
  } catch {
    // Proceed to container check / readiness wait below.
  }

  if (APPROVED_LOCAL_REDIS_HOSTS.has(hostname)) {
    const status = getLocalContainerStatus();
    if (status === "exited" || status === "created") {
      console.info(
        `[redis-test-cli] Starting stopped local test Redis container '${LOCAL_TEST_REDIS_CONTAINER}'...`,
      );
      execFileSync("docker", ["start", LOCAL_TEST_REDIS_CONTAINER], {
        stdio: "inherit",
      });
    } else if (status === "paused") {
      console.info(
        `[redis-test-cli] Unpausing local test Redis container '${LOCAL_TEST_REDIS_CONTAINER}'...`,
      );
      execFileSync("docker", ["unpause", LOCAL_TEST_REDIS_CONTAINER], {
        stdio: "inherit",
      });
    }

    if (status !== null) {
      const deadline = Date.now() + REDIS_READINESS_TIMEOUT_MS;
      while (Date.now() < deadline) {
        try {
          if (await pingRedisEndpoint(redisTestUrl)) {
            return;
          }
        } catch {
          // Wait until container accepts Redis commands.
        }
        await new Promise((resolve) =>
          setTimeout(resolve, REDIS_POLL_INTERVAL_MS),
        );
      }
    }

    throw new Error(
      `Test Redis is not reachable at ${hostname}:${port}. Ensure Docker Desktop is running and container '${LOCAL_TEST_REDIS_CONTAINER}' is started.`,
    );
  }

  throw new Error(
    `Remote test Redis at ${hostname}:${port} did not respond to PING.`,
  );
}

async function main() {
  const redisTestUrl = loadValidatedRedisTestUrl();
  await ensureRedisTestReady(redisTestUrl);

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
}

if (require.main === module) {
  main().catch((error) => {
    if (error && typeof error === "object" && "status" in error) {
      process.exit(typeof error.status === "number" ? error.status : 1);
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

module.exports = {
  getValidatedRedisHost,
  getDisallowedRedisHosts,
  loadValidatedRedisTestUrl,
  ensureRedisTestReady,
};
