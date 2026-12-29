"use strict";

const path = require("node:path");

const backendDir = path.resolve(__dirname, "..");
process.chdir(backendDir);

require(path.resolve(backendDir, "test/scripts/prisma-tsnode-hook.cjs"));
require("ts-node").register({
  project: path.resolve(backendDir, "tsconfig.json"),
  compilerOptions: {
    module: "commonjs",
    moduleResolution: "node",
  },
});

const { runCatalogSeedCli } = require(
  path.resolve(backendDir, "src/infrastructure/database/prisma/seed-catalog.ts"),
);

async function main() {
  if (process.argv.includes("--check")) {
    if (typeof runCatalogSeedCli !== "function") {
      throw new Error("runCatalogSeedCli export was not resolved.");
    }
    console.info(
      "[CATALOG SEED CHECK] CLI runtime and TypeScript modules loaded successfully.",
    );
    return;
  }

  await runCatalogSeedCli();
}

main().catch((error) => {
  const message =
    error instanceof Error
      ? error.message
      : "Failed to seed Position and Skill catalogs.";
  console.error(`[CATALOG SEED ERROR] ${message}`);
  process.exit(1);
});
