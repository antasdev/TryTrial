"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

const backendDir = path.resolve(__dirname, "../..");

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  return dotenv.parse(fs.readFileSync(filePath, "utf8"));
}

function getValidatedHost(rawUrl, label) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`${label} must use postgresql:// or postgres://.`);
  }
  if (!parsed.hostname) {
    throw new Error(`${label} must include a hostname.`);
  }
  return parsed.hostname.toLowerCase();
}

function getDisallowedHosts() {
  const disallowed = new Set();
  for (const file of [".env", ".env.development", ".env.production"]) {
    const parsed = parseEnvFile(path.resolve(backendDir, file));
    for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
      const value = (parsed[key] || "").trim();
      if (!value) continue;
      try {
        disallowed.add(new URL(value).hostname.toLowerCase());
      } catch {
        // Ignore non-URL entries.
      }
    }
  }
  return disallowed;
}

function loadValidatedTestEnv(requireDirect) {
  const envTestPath = path.resolve(backendDir, ".env.test");
  const envTest = parseEnvFile(envTestPath);

  const databaseTestUrl = (
    process.env.DATABASE_TEST_URL ||
    envTest.DATABASE_TEST_URL ||
    ""
  ).trim();

  if (!databaseTestUrl) {
    throw new Error(
      "DATABASE_TEST_URL is required in backend/.env.test or the environment. Never falling back to DATABASE_URL.",
    );
  }

  const disallowed = getDisallowedHosts();
  const dbTestHost = getValidatedHost(databaseTestUrl, "DATABASE_TEST_URL");
  if (disallowed.has(dbTestHost)) {
    throw new Error(
      "Refusing to run against a production or development database host.",
    );
  }

  const directTestUrl = (
    process.env.DIRECT_TEST_URL ||
    envTest.DIRECT_TEST_URL ||
    ""
  ).trim();

  if (requireDirect && !directTestUrl) {
    throw new Error(
      "DIRECT_TEST_URL is required in backend/.env.test or the environment to run Prisma test migrations.",
    );
  }

  if (directTestUrl) {
    const directHost = getValidatedHost(directTestUrl, "DIRECT_TEST_URL");
    if (disallowed.has(directHost)) {
      throw new Error(
        "Refusing to migrate a production or development database host.",
      );
    }
  }

  return { databaseTestUrl, directTestUrl };
}

const mode = process.argv[2];

try {
  if (mode === "migrate") {
    const { databaseTestUrl, directTestUrl } = loadValidatedTestEnv(true);
    execFileSync(
      "npx",
      ["prisma", "migrate", "deploy", "--config=prisma7.config.ts"],
      {
        cwd: backendDir,
        stdio: "inherit",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          NODE_ENV: "test",
          DOTENV_CONFIG_PATH: ".env.test",
          DATABASE_TEST_URL: databaseTestUrl,
          DIRECT_TEST_URL: directTestUrl,
          DATABASE_URL: databaseTestUrl,
          DIRECT_URL: directTestUrl,
        },
      },
    );
  } else if (mode === "test") {
    const { databaseTestUrl, directTestUrl } = loadValidatedTestEnv(false);
    execFileSync(
      "npx",
      ["jest", "--config", "./test/jest-pg.json", ...process.argv.slice(3)],
      {
        cwd: backendDir,
        stdio: "inherit",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          NODE_ENV: "test",
          DATABASE_TEST_URL: databaseTestUrl,
          ...(directTestUrl ? { DIRECT_TEST_URL: directTestUrl } : {}),
        },
      },
    );
  } else {
    throw new Error(`Unknown mode "${mode}". Expected "migrate" or "test".`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
